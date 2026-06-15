import { AnimatedBackground } from "@/components/visual/AnimatedBackground";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4">
      <AnimatedBackground />
      <div className="w-full max-w-md animate-scale-in">{children}</div>
    </div>
  );
}
