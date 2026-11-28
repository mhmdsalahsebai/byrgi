import { Brand } from "@/components/Brand";
import { SignInForm } from "@/components/auth/SignInForm";
import { AuthFrame } from "@/components/ui/Scenery";

export const metadata = { title: "Sign in · Byrgi" };

export default function LoginPage() {
  return (
    <AuthFrame brand={<Brand />} footer="Accounts are created by an admin on the Users page.">
      <SignInForm />
    </AuthFrame>
  );
}
