"use client";

import { createAuthClient } from "better-auth/react";
import { organizationClient, twoFactorClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  plugins: [
    organizationClient(),
    twoFactorClient({
      // Tras un sign-in con 2FA pendiente, Better Auth redirige aquí para
      // pedir el código — la pantalla lee el estado desde su propio hook.
      onTwoFactorRedirect() {
        window.location.href = "/login/2fa";
      },
    }),
  ],
});

export const { signIn, signUp, signOut } = authClient;
