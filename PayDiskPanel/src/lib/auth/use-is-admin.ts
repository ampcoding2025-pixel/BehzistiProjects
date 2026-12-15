"use client";

import { useEffect, useState } from "react";

/** Session role === admin (for gating DB/config badges and guide copy). */
export function useIsAdmin(): boolean {
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d?.ok && d.user?.role === "admin") {
          setIsAdmin(true);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return isAdmin;
}
