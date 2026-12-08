import { useEffect, useState, type ReactNode } from "react";
import { defineApplicationShell, type ApplicationShellDefinition } from "../../../../packages/presentation/src/shell-contracts";

export const primaryShellDefinition = defineApplicationShell({
  id: "sam-travels.primary-shell",
  version: 2,
  initialScreen: "Drive",
  navigation: [
    { screen: "Drive", label: "Drive", icon: "drive" },
    { screen: "Timeline", label: "Timeline", icon: "timeline" },
    { screen: "Performance", label: "Performance", icon: "performance" },
    { screen: "Admin", label: "Business", icon: "business" },
  ] as const,
});
export type PrimaryScreen = typeof primaryShellDefinition.navigation[number]["screen"];
export function NavigationIcon({ name }: { name: string }) {
  const shared = {
    width: 22, height: 22, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const, "aria-hidden": true as const,
  };
  switch (name) {
    case "drive":
      return <svg {...shared}><path d="M5 16.5 6.8 9h10.4l1.8 7.5" /><path d="M4 16.5h16v2a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z" /><path d="m7 9 1.2-3h7.6L17 9" /><circle cx="7.5" cy="16.5" r="1" /><circle cx="16.5" cy="16.5" r="1" /></svg>;
    case "timeline":
      return <svg {...shared}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 9h16M8 13h2M8 16h5" /></svg>;
    case "performance":
      return <svg {...shared}><path d="M4 19V5M4 19h17" /><path d="m7 15 4-4 3 2 5-6" /><path d="M16 7h3v3" /></svg>;
    case "business":
      return <svg {...shared}><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5M8 10h.01M12 10h.01M16 10h.01" /></svg>;
    default:
      return <span className="navigation-icon-fallback" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>;
  }
}

export type ApplicationShellProps = Readonly<{
  shellDefinition: ApplicationShellDefinition<PrimaryScreen, string>;
  activeScreen: PrimaryScreen;
  onNavigate: (screen: PrimaryScreen) => void;
  settingsContent: ReactNode;
  globalStatusContent?: ReactNode;
  children: ReactNode;
}>;

/** Replaceable shell renderer; navigation identity is supplied by the application. */
export function ApplicationShell({
  shellDefinition,
  activeScreen,
  onNavigate,
  settingsContent,
  globalStatusContent,
  children,
}: ApplicationShellProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    const update = () => {
      const active = document.activeElement;
      const editable = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);
      const height = viewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty("--app-visual-viewport-height", height + "px");
      setKeyboardOpen(!!editable && window.innerHeight - height > 120);
    };
    const focusOut = () => window.setTimeout(update, 0);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", focusOut);
    window.addEventListener("resize", update);
    viewport?.addEventListener("resize", update);
    update();
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", focusOut);
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("resize", update);
    };
  }, []);
  return <main className={"shell" + (keyboardOpen ? " keyboard-open" : "")}>
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">ST</div>
        <div><strong>Sam Travels</strong><span>{activeScreen === "Admin" ? "Business" : activeScreen}</span></div>
      </div>
      <button className={settingsOpen ? "settings-trigger active" : "settings-trigger"} type="button" onClick={() => setSettingsOpen(open => !open)}
        aria-label="Settings" aria-expanded={settingsOpen} aria-controls="application-settings">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2A1.7 1.7 0 0 0 7.8 17l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2A1.7 1.7 0 0 0 5.4 6.8l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a1.7 1.7 0 0 1 3.4 0v.2A1.7 1.7 0 0 0 17 4.4l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 1.9Z" /></svg>
      </button>
    </header>
    {globalStatusContent ? <div className="shell-global-status" role="status" aria-live="polite">{globalStatusContent}</div> : null}
    <aside id="application-settings" className="settings-panel" aria-label="Application settings" hidden={!settingsOpen}>
      <div className="settings-panel-heading"><div><small>APPLICATION</small><h2>Settings</h2></div>
        <button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings">×</button></div>
      {settingsContent}
    </aside>
    <div className="screen-scroll">{children}</div>
    <nav className="bottom-navigation" aria-label="Primary navigation">
      {shellDefinition.navigation.map(item => <button key={item.screen}
        className={activeScreen === item.screen ? "bottom-navigation-item active" : "bottom-navigation-item"}
        onClick={() => { onNavigate(item.screen); setSettingsOpen(false); }}
        aria-current={activeScreen === item.screen ? "page" : undefined}>
        <NavigationIcon name={item.icon} /><span>{item.label}</span>
      </button>)}
    </nav>
  </main>;
}
