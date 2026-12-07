import { useLayoutEffect, useState } from "react";
import { holdBoot, booting } from "../lib/boot";
import { LogoMark } from "./ui";

/**
 * Every wait while the CRM opens (saved sign-in, access check, a page's code). During the first open it draws
 * nothing and holds index.html's boot screen instead — one screen from tap to workspace, never a login form or a
 * second loader in between. Later (a page's code arriving mid-session) it is the small in-app loader.
 */
export function BootScreen() {
  const [boot] = useState(booting);
  useLayoutEffect(() => (boot ? holdBoot() : undefined), [boot]);
  if (boot) return null;
  return <div className="loading-screen" role="status"><LogoMark size={40} /><span>Opening your workspace</span></div>;
}
