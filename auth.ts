import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

// Google is the ONLY identity provider. A player tag is public data and must never
// authenticate anyone — it's an optional profile attribute attached after sign-in.
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt" },
  callbacks: {
    // Expose a stable user id (Google `sub`) to the session for keying stored data.
    session({ session, token }) {
      if (session.user && token.sub) (session.user as { id?: string }).id = token.sub;
      return session;
    },
  },
});
