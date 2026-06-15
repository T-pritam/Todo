import { redirect } from "next/navigation";
import { CheckSquare } from "lucide-react";
import { getSessionUser } from "@/lib/api-helpers";
import { TasksProvider } from "@/components/providers/TasksProvider";
import { Sidebar } from "@/components/layout/Sidebar";
import { BottomNav } from "@/components/layout/BottomNav";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { TaskDrawer } from "@/components/tasks/TaskDrawer";
import { AnimatedBackground } from "@/components/visual/AnimatedBackground";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.authenticated) {
    redirect(user.needsSetup ? "/setup-totp" : "/verify-totp");
  }

  return (
    <TasksProvider>
      <div className="min-h-screen">
        <AnimatedBackground />
        <Sidebar email={user.email} />

        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-4 py-3 backdrop-blur md:hidden">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <CheckSquare className="h-4 w-4" />
          </div>
          <span className="font-semibold">Jarvis</span>
          <ThemeToggle className="ml-auto" />
        </header>

        <main className="md:pl-60">
          <div className="mx-auto w-full px-4 pb-24 pt-4 md:px-8 md:pb-8 md:pt-6">
            {children}
          </div>
        </main>

        <BottomNav />
        <TaskDrawer />
      </div>
    </TasksProvider>
  );
}
