import type { APIGatewayProxyHandlerV2 } from "aws-lambda";

export const lambdaHandler: APIGatewayProxyHandlerV2 = async (
  event
) => {
  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      success: true,
      data: {
        status: "ok"
      },
      requestId: event.requestContext.requestId
    })
  };
};