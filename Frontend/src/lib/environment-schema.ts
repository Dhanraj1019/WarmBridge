import { z } from "zod";

export const environmentSchema = z.object({
  VITE_API_BASE_URL: z.url().refine((value) => {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    );
  }),
  VITE_COGNITO_USER_POOL_ID: z.string().regex(/^[a-z0-9-]+_[A-Za-z0-9]+$/),
  VITE_COGNITO_USER_POOL_CLIENT_ID: z.string().regex(/^[a-z0-9]{1,128}$/),
});
