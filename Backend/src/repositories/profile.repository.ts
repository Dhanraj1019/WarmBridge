import {
  GetCommand,
  PutCommand,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
import { documentClient } from "../config/dynamodb.js";
import { getEnvironment } from "../config/env.js";
import { userProfileSchema } from "../schemas/profile.js";
import type { UserProfile } from "../types/profile.js";
import { databaseFailure } from "../utils/database.js";
import { InvalidProfileError, ProfileConflictError } from "../utils/errors.js";
import type { TransactionItem } from "./transaction.js";

export function prepareActorCheck(profile: UserProfile): TransactionItem {
  const scoped =
    profile.role === "CENTRE_MANAGER" || profile.role === "SHELTER_MANAGER";
  return {
    ConditionCheck: {
      TableName: getEnvironment().TABLE_NAME,
      Key: { PK: profile.PK, SK: "PROFILE" },
      ConditionExpression:
        "active = :yes AND #role = :role AND campaignId = :campaign AND #version = :version AND userId = :sub AND entityType = :entity" +
        (scoped
          ? " AND organizationId = :org"
          : " AND attribute_not_exists(organizationId)"),
      ExpressionAttributeNames: { "#role": "role", "#version": "version" },
      ExpressionAttributeValues: {
        ":yes": true,
        ":role": profile.role,
        ":campaign": profile.campaignId,
        ":version": profile.version,
        ":sub": profile.userId,
        ":entity": "PROFILE",
        ...(scoped ? { ":org": profile.organizationId } : {}),
      },
    },
  };
}

interface CreateProfileOptions {
  client?: Pick<DynamoDBDocumentClient, "send">;
  abortSignal?: AbortSignal;
  environment?: ReturnType<typeof getEnvironment>;
}

/** A conditional create only. No update, role change or reactivation path exists. */
export async function createProfileIfAbsent(
  candidate: UserProfile,
  {
    client = documentClient,
    abortSignal,
    environment,
  }: CreateProfileOptions = {},
): Promise<"created" | "existing"> {
  const { TABLE_NAME, CAMPAIGN_ID } = environment ?? getEnvironment();
  const parsed = userProfileSchema.safeParse(candidate);
  if (
    !parsed.success ||
    candidate.PK !== `USER#${candidate.userId}` ||
    candidate.campaignId !== CAMPAIGN_ID ||
    !candidate.active ||
    candidate.version !== 1 ||
    candidate.createdAt !== candidate.updatedAt
  )
    throw new InvalidProfileError();
  try {
    await client.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: parsed.data,
        ConditionExpression:
          "attribute_not_exists(PK) AND attribute_not_exists(SK)",
      }),
      { abortSignal },
    );
    return "created";
  } catch (error) {
    if (!(
      error &&
      typeof error === "object" &&
      "name" in error &&
      error.name === "ConditionalCheckFailedException"
    )) {
      throw databaseFailure(error, "PutItem");
    }
  }

  // A losing concurrent creator/repeated event must inspect the winner consistently.
  let item: unknown;
  try {
    const response = await client.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: candidate.PK, SK: candidate.SK },
        ConsistentRead: true,
      }),
      { abortSignal },
    );
    item = response.Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }
  const existing = userProfileSchema.safeParse(item);
  if (!existing.success) throw new ProfileConflictError();
  const record = existing.data;
  // Ignore newly generated timestamps on retries; accept only an unchanged initial profile.
  if (
    record.PK !== candidate.PK ||
    record.userId !== candidate.userId ||
    record.campaignId !== candidate.campaignId ||
    record.role !== candidate.role ||
    !record.active ||
    record.displayName !== candidate.displayName ||
    record.organizationId !== candidate.organizationId ||
    record.version !== 1 ||
    record.createdAt !== record.updatedAt
  )
    throw new ProfileConflictError();
  return "existing";
}

export async function getProfileBySub(
  sub: string,
): Promise<UserProfile | null> {
  const { TABLE_NAME, CAMPAIGN_ID } = getEnvironment();
  const key = { PK: `USER#${sub}`, SK: "PROFILE" };
  let item: unknown;

  try {
    const result = await documentClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: key,
        ConsistentRead: true,
      }),
    );
    item = result.Item;
  } catch (error) {
    throw databaseFailure(error, "GetItem");
  }

  if (item === undefined) return null;

  const parsed = userProfileSchema.safeParse(item);
  if (!parsed.success) throw new InvalidProfileError();
  const profile = parsed.data;
  if (
    profile.PK !== key.PK ||
    profile.userId !== sub ||
    profile.campaignId !== CAMPAIGN_ID
  ) {
    throw new InvalidProfileError();
  }
  return profile;
}
