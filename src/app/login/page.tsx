import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";

export default function LoginPage() {
  return (
    <div className="flex flex-col items-center gap-4 py-10">
      <AuthForm mode="login" />
      <p className="text-sm text-stone-600">
        No account yet?{" "}
        <Link href="/register" className="font-medium text-stone-900 underline">
          Create one
        </Link>
      </p>
    </div>
  );
}
