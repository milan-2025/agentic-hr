import { requireUser } from "@/lib/auth/session";
import { SignOutButton } from "@/components/auth/sign-out-button";

/** Post-login landing. Step 5 turns this into "go to your company / create one". */
export default async function HomePage() {
  const user = await requireUser("/home");
  return (
    <main className="mx-auto grid max-w-md gap-4 p-6">
      <h1 className="text-2xl font-semibold">Hi {user.name}</h1>
      <p className="text-sm text-muted-foreground">Signed in as {user.email}</p>
      <SignOutButton />
    </main>
  );
}
