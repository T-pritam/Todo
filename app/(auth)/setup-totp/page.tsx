"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/auth-context";
import Image from "next/image";
import { toast } from "sonner";
import { Loader2, QrCode } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function SetupTotpPage() {
  const router = useRouter();
  const { update } = useSession();
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string>("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth/setup-totp")
      .then((r) => r.json())
      .then((data) => {
        if (data.qrDataUrl) {
          setQr(data.qrDataUrl);
          setSecret(data.secret ?? "");
        } else {
          toast.error("Could not start TOTP setup");
        }
      })
      .catch(() => toast.error("Could not start TOTP setup"));
  }, []);

  async function onConfirm() {
    if (!/^\d{6}$/.test(code)) {
      toast.error("Enter the 6-digit code from your authenticator app");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/setup-totp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        toast.error("Invalid code. Please try again.");
        return;
      }
      // Flip the session to fully authenticated (jwt callback re-verifies code).
      await update({ totpCode: code });
      toast.success("Two-factor authentication enabled");
      router.push("/board");
      router.refresh();
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="shadow-lg">
      <CardHeader className="space-y-2 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <QrCode className="h-6 w-6" />
        </div>
        <CardTitle className="text-2xl">Set up 2FA</CardTitle>
        <CardDescription>
          Scan this QR code with Google Authenticator or Authy, then enter the
          6-digit code to finish.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex justify-center">
          {qr ? (
            <Image
              src={qr}
              alt="TOTP QR code"
              width={200}
              height={200}
              unoptimized
              className="rounded-lg border bg-white p-2"
            />
          ) : (
            <div className="flex h-[200px] w-[200px] items-center justify-center rounded-lg border">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>
        {secret && (
          <p className="text-center text-xs text-muted-foreground">
            Can&apos;t scan? Enter this key manually:
            <br />
            <span className="font-mono text-foreground break-all">{secret}</span>
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="code">Verification code</Label>
          <Input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="text-center text-lg tracking-[0.5em]"
          />
        </div>
        <Button onClick={onConfirm} className="w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Verify &amp; continue
        </Button>
      </CardContent>
    </Card>
  );
}
