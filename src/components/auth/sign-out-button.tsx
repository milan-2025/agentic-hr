"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";

export function SignOutButton(props: ComponentProps<typeof Button>) {
  return (
    <Button variant="outline" onClick={() => void signOut({ callbackUrl: "/login" })} {...props}>
      <LogOut /> Log out
    </Button>
  );
}
