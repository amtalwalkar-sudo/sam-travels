import type { ApplicationShellProps } from "./ApplicationShell";

/** D-04 browser observation shell. The actual App-supplied children are rendered unchanged. */
export function D04BrowserTestShell({
  shellDefinition, activeScreen, onNavigate, settingsContent, children,
}: ApplicationShellProps) {
  return <main data-d04-ready="true" data-d04-active-screen={activeScreen}>
    <nav aria-label="D-04 test navigation">
      {shellDefinition.navigation.map(item => <button key={item.screen} type="button"
        data-d04-nav={item.screen} aria-current={activeScreen === item.screen ? "page" : undefined}
        onClick={() => onNavigate(item.screen)}>{item.label}</button>)}
    </nav>
    <button type="button" data-d04-settings-trigger
      onClick={() => document.getElementById("d04-settings")?.toggleAttribute("hidden")}>Test settings</button>
    <aside id="d04-settings" hidden data-d04-settings>{settingsContent}</aside>
    <section data-d04-primary-content>{children}</section>
  </main>;
}
