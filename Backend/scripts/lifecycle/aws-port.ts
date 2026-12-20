import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import {
  CloudFormationClient,
  DescribeStacksCommand,
  GetTemplateCommand,
} from "@aws-sdk/client-cloudformation";
import { DynamoDBClient, DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  ScanCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  CognitoIdentityProviderClient,
  DescribeUserPoolCommand,
  ListUsersCommand,
  AdminGetUserCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  type Port,
  type Target,
  type Snapshot,
  type Item,
  requireSafe,
  hash,
  keyOf,
  identitySchema,
  targetSchema,
} from "./contracts.js";

type Clients = {
  sts: Pick<STSClient, "send">;
  cfn: Pick<CloudFormationClient, "send">;
  ddb: Pick<DynamoDBClient, "send">;
  doc: Pick<DynamoDBDocumentClient, "send">;
  cognito: Pick<CognitoIdentityProviderClient, "send">;
};
/** Dependency injection is used in local tests. Construction never sends a request. */
export function createAwsPort(
  clients?: Clients,
  wait = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Port {
  if (!clients) {
    requireSafe(
      !Object.keys(process.env).some((k) => k.startsWith("AWS_ENDPOINT_URL")),
      "CUSTOM_ENDPOINT_FORBIDDEN",
    );
    const config = {
      region: "ap-south-1",
      maxAttempts: 1,
      ignoreConfiguredEndpointUrls: true,
      requestHandler: {
        connectionTimeout: 1000,
        requestTimeout: 5000,
        socketTimeout: 5000,
      },
    };
    const ddb = new DynamoDBClient(config);
    clients = {
      sts: new STSClient(config),
      cfn: new CloudFormationClient(config),
      ddb,
      doc: DynamoDBDocumentClient.from(ddb, {
        marshallOptions: { removeUndefinedValues: true },
      }),
      cognito: new CognitoIdentityProviderClient(config),
    };
  }
  const c = clients;
  const inspect = async (raw: Target) => {
    const t = targetSchema.parse(raw);
    const caller = await c.sts.send(new GetCallerIdentityCommand({}));
    requireSafe(
      caller.Account === t.accountId && caller.Arn,
      "WRONG_AWS_ACCOUNT",
    );
    const result = await c.cfn.send(
      new DescribeStacksCommand({ StackName: t.stackArn }),
    );
    const stack = result.Stacks?.[0];
    requireSafe(
      result.Stacks?.length === 1 &&
        stack?.StackId === t.stackArn &&
        stack.StackName === t.stackName &&
        [
          "CREATE_COMPLETE",
          "UPDATE_COMPLETE",
          "UPDATE_ROLLBACK_COMPLETE",
        ].includes(stack.StackStatus ?? ""),
      "WRONG_OR_UNSTABLE_STACK",
    );
    const outputs = new Map(
      stack.Outputs?.map((o) => [o.OutputKey, o.OutputValue]),
    );
    requireSafe(
      outputs.get("TableName") === t.tableName &&
        outputs.get("TableArn") === t.tableArn &&
        outputs.get("UserPoolId") === t.poolId,
      "WRONG_STACK_RESOURCES",
    );
    const table = (
      await c.ddb.send(new DescribeTableCommand({ TableName: t.tableName }))
    ).Table;
    requireSafe(
      table?.TableArn === t.tableArn && table.TableStatus === "ACTIVE",
      "TABLE_NOT_VERIFIED",
    );
    const pool = (
      await c.cognito.send(
        new DescribeUserPoolCommand({ UserPoolId: t.poolId }),
      )
    ).UserPool;
    requireSafe(
      pool?.Arn ===
        `arn:aws:cognito-idp:${t.region}:${t.accountId}:userpool/${t.poolId}`,
      "POOL_NOT_VERIFIED",
    );
    const template = await c.cfn.send(
      new GetTemplateCommand({
        StackName: t.stackArn,
        TemplateStage: "Processed",
      }),
    );
    const body = JSON.parse(template.TemplateBody ?? "null") as {
      Resources?: Record<
        string,
        {
          Properties?: { Environment?: { Variables?: Record<string, string> } };
        }
      >;
    };
    const writers = [
      "DonationsFunction",
      "OperationsFunction",
      "DeliveriesFunction",
      "RequirementsFunction",
      "AdminManagementFunction",
    ];
    const modes = writers.map((name) => {
      const vars = body.Resources?.[name]?.Properties?.Environment?.Variables;
      requireSafe(
        vars?.CAMPAIGN_ID === t.campaignId &&
          ["DISABLED", "ENFORCED"].includes(vars.LIFECYCLE_REVISION_MODE ?? ""),
        "INCOMPATIBLE_WRITER_TEMPLATE",
      );
      if (name === "AdminManagementFunction")
        requireSafe(
          vars.LIFECYCLE_ACTIONS_ENABLED === "false",
          "LIFECYCLE_ACTIONS_MUST_BE_OFF",
        );
      return vars.LIFECYCLE_REVISION_MODE!;
    });
    requireSafe(new Set(modes).size === 1, "MIXED_WRITER_MODES");
    return {
      operatorArn: caller.Arn,
      templateHash: hash(body),
      revisionMode: modes[0] as "DISABLED" | "ENFORCED",
    };
  };
  const snapshot = async (t: Target): Promise<Snapshot> => {
    await inspect(t);
    const records: Item[] = [],
      seen = new Set<string>();
    let cursor: Record<string, unknown> | undefined;
    let pages = 0,
      evaluated = 0;
    do {
      requireSafe(++pages <= 500, "TABLE_PAGINATION_BOUND");
      const page = await c.doc.send(
        new ScanCommand({
          TableName: t.tableName,
          ConsistentRead: true,
          Limit: 25,
          ExclusiveStartKey: cursor,
          ReturnConsumedCapacity: "TOTAL",
        }),
      );
      evaluated += page.ScannedCount ?? (page.Items ?? []).length;
      requireSafe(evaluated <= 10000, "TABLE_INVENTORY_BOUND");
      for (const row of page.Items ?? []) {
        requireSafe(
          typeof row.PK === "string" && typeof row.SK === "string",
          "MALFORMED_TABLE_KEY",
        );
        if (
          row.entityType === "PROFILE" ||
          row.SK === "PROFILE" ||
          row.PK.startsWith(`CAMP#${t.campaignId}#`)
        )
          records.push(row);
      }
      cursor = page.LastEvaluatedKey;
      if (cursor) {
        requireSafe(
          typeof cursor.PK === "string" &&
            typeof cursor.SK === "string" &&
            !seen.has(keyOf(cursor)),
          "TABLE_PAGINATION_INCOMPLETE",
        );
        seen.add(keyOf(cursor));
      }
      // Conservative read budget <=25 reported units/sec; no capacity changes.
      await wait(
        Math.max(
          100,
          Math.ceil((page.ConsumedCapacity?.CapacityUnits ?? 25) * 40),
        ),
      );
    } while (cursor);
    const identities: Snapshot["identities"] = [],
      tokens = new Set<string>();
    let token: string | undefined;
    pages = 0;
    do {
      requireSafe(++pages <= 400, "POOL_PAGINATION_BOUND");
      const page = await c.cognito.send(
        new ListUsersCommand({
          UserPoolId: t.poolId,
          Limit: 25,
          PaginationToken: token,
        }),
      );
      for (const listed of page.Users ?? []) {
        requireSafe(
          listed.Username && identities.length < 10000,
          "POOL_INVENTORY_BOUND",
        );
        const found = await c.cognito.send(
          new AdminGetUserCommand({
            UserPoolId: t.poolId,
            Username: listed.Username,
          }),
        );
        requireSafe(
          found.Username === listed.Username,
          "CANONICAL_IDENTITY_CHANGED",
        );
        const attrs = found.UserAttributes ?? [];
        requireSafe(
          new Set(attrs.map((a) => a.Name)).size === attrs.length,
          "DUPLICATE_PROVIDER_ATTRIBUTES",
        );
        identities.push(
          identitySchema.parse({
            username: found.Username,
            sub: attrs.find((a) => a.Name === "sub")?.Value,
            enabled: found.Enabled,
            status: found.UserStatus,
          }),
        );
        await wait(200);
      }
      token = page.PaginationToken;
      if (token) {
        requireSafe(!tokens.has(token), "POOL_PAGINATION_INCOMPLETE");
        tokens.add(token);
      }
    } while (token);
    return {
      target: t,
      capturedAt: new Date().toISOString(),
      records,
      identities,
      tableComplete: true,
      poolComplete: true,
    };
  };
  return {
    inspect,
    snapshot,
    now: () => new Date().toISOString(),
    pause: () => wait(1000),
    get: async (t, key) =>
      (
        await c.doc.send(
          new GetCommand({
            TableName: t.tableName,
            Key: key,
            ConsistentRead: true,
          }),
        )
      ).Item,
    transact: async (t, items, token) => {
      requireSafe(
        items.every(
          (i) =>
            (i.Put ?? i.ConditionCheck ?? i.Update ?? i.Delete)?.TableName ===
            t.tableName,
        ),
        "TRANSACTION_WRONG_TABLE",
      );
      await c.doc.send(
        new TransactWriteCommand({
          TransactItems: items,
          ClientRequestToken: token,
          ReturnConsumedCapacity: "TOTAL",
        }),
      );
    },
  };
}
