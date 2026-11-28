"use client";

import { createAuthClient } from "better-auth/react";
import { adminClient, twoFactorClient } from "better-auth/client/plugins";
import { apiKeyClient } from "@better-auth/api-key/client";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { ac, roles } from "@/lib/permissions";

export const authClient = createAuthClient({
  plugins: [
    adminClient({ ac, roles }),
    twoFactorClient(), // the sign-in form handles the second step itself
    apiKeyClient(),
    oauthProviderClient(),
  ],
});
