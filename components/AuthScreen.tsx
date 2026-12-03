"use client";

import { useState } from "react";
import { supabase, supabaseHost } from "@/lib/supabase";
import { useAuthPrefs, useUIActions } from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import { Lock, Mail, Key, Sparkles } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function AuthScreen() {
    const { accentColor = "#3b82f6" } = useAuthPrefs();
  const { triggerToast } = useUIActions();
    const [isLogin, setIsLogin] = useState(true);
    const [isReset, setIsReset] = useState(false);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [errorDetail, setErrorDetail] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setErrorDetail(null);

        // Note: missing Supabase env vars are now caught loudly in
        // `lib/supabase.ts` (dev throws, prod logs + uses an obvious fake
        // URL so auth fails fast). The previous "missing env" guard here
        // was unreachable — removed.

        try {
            if (isReset) {
                const { error } = await supabase.auth.resetPasswordForEmail(email, {
                    redirectTo: `${window.location.origin}/reset-password`
                });
                if (error) throw error;
                triggerToast("Password reset email sent! Check your inbox.");
                setIsReset(false);
            } else if (isLogin) {
                const { error } = await supabase.auth.signInWithPassword({ email, password });
                if (error) throw error;
                triggerToast("Authentication successful!");
            } else {
                const { error } = await supabase.auth.signUp({ email, password });
                if (error) throw error;
                triggerToast("Account created successfully! Check your email.");
            }
        } catch (error: unknown) {
            const errName = error instanceof Error ? error.name : "Error";
            const rawMessage = error instanceof Error ? error.message : "Failed to authenticate.";
            const isNetworkError =
                errName === "AuthRetryableFetchError" ||
                errName === "TypeError" ||
                /failed to fetch|network|load failed/i.test(rawMessage);
            const displayMessage = isNetworkError
                ? `Network error (${errName}: ${rawMessage}) reaching ${supabaseHost}.`
                : rawMessage;
            setErrorDetail(displayMessage);
            triggerToast(displayMessage);
            NativeHaptics.errorShake();
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="absolute inset-0 z-[9999] bg-background/80 backdrop-blur-2xl flex flex-col items-center justify-center p-6 rounded-[inherit]">
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-[340px] bg-card p-8 rounded-[2.5rem] shadow-heavy border border-border/80">
                
                <div className="flex justify-center mb-6">
                    <div style={{ backgroundColor: `${accentColor}1A`, color: accentColor }} className="p-4 rounded-full border border-border/50">
                        <Sparkles className="w-8 h-8" aria-hidden="true" />
                    </div>
                </div>

                <div className="text-center mb-8">
                    <h1 className="text-3xl font-black text-foreground tracking-tight">Tracker</h1>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mt-2">
                        {isReset ? "Reset Password" : (isLogin ? "Welcome back" : "Create Account")}
                    </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="relative">
                        <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
                        <input
                            type="email"
                            placeholder="Email address"
                            aria-label="Email address"
                            autoComplete="email"
                            value={email}
                            onChange={e=>setEmail(e.target.value)}
                            className="w-full bg-muted/60 text-sm font-semibold pl-11 pr-4 py-3.5 rounded-xl border border-border focus:border-primary outline-none transition-colors"
                            required
                        />
                    </div>
                    
                    <AnimatePresence>
                      {!isReset && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="relative">
                            <Key className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
                            <input
                                type="password"
                                placeholder="Password"
                                aria-label="Password"
                                autoComplete={isLogin ? "current-password" : "new-password"}
                                value={password}
                                onChange={e=>setPassword(e.target.value)}
                                className="w-full bg-muted/60 text-sm font-semibold pl-11 pr-4 py-3.5 rounded-xl border border-border focus:border-primary outline-none transition-colors"
                                required={!isReset}
                            />
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {!isReset && isLogin && (
                        <div className="flex justify-end pt-1">
                            <button type="button" onClick={() => setIsReset(true)} className="text-xs font-bold text-muted-foreground hover:text-primary transition-colors">
                                Forgot Password?
                            </button>
                        </div>
                    )}

                    {errorDetail && (
                        <p
                            role="alert"
                            className="text-xs font-semibold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2 text-center break-words"
                        >
                            {errorDetail}
                        </p>
                    )}

                    <button
                        disabled={loading}
                        type="submit"
                        style={{ backgroundColor: accentColor, boxShadow: `0 0 20px ${accentColor}60` }}
                        className="w-full text-white py-4 mt-2 rounded-xl font-bold active:scale-[0.98] transition-all flex justify-center items-center gap-2"
                    >
                        {loading ? "Processing..." : (isReset ? "Send Reset Link" : (isLogin ? "Sign In" : "Sign Up"))}
                        {!loading && !isReset && <Lock className="w-4 h-4" aria-hidden="true" />}
                    </button>
                </form>

                <div className="mt-6 text-center flex flex-col gap-3">
                    {isReset ? (
                       <button type="button" onClick={() => { setIsReset(false); setErrorDetail(null); }} className="text-xs font-bold text-muted-foreground hover:text-foreground transition-colors">
                            Back to Sign In
                       </button>
                    ) : (
                       <button type="button" onClick={() => { setIsLogin(!isLogin); setErrorDetail(null); }} className="text-xs font-bold text-muted-foreground hover:text-foreground transition-colors">
                           {isLogin ? "New to Tracker? Create an account." : "Already have an account? Sign In."}
                       </button>
                    )}
                </div>
            </motion.div>
        </div>
    );
}
