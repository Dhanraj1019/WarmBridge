import { Amplify } from "aws-amplify";
import { getEnvironment } from "./env";

export function configureAuthentication() {
  const config = getEnvironment();
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.VITE_COGNITO_USER_POOL_ID,
        userPoolClientId: config.VITE_COGNITO_USER_POOL_CLIENT_ID,
        loginWith: { email: true },
      },
    },
  });
}
