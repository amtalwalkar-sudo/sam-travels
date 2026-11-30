import { defineApplicationShell } from "../../../../packages/presentation/src/shell-contracts";

/** Product-owned destination identity, separate from the replaceable shell renderer. */
export const primaryShellDefinition = defineApplicationShell({
  id: "sam-travels.primary-shell",
  version: 2,
  initialScreen: "Drive",
  navigation: [
    { screen: "Drive", label: "Drive", icon: "drive" },
    { screen: "Timeline", label: "Timeline", icon: "timeline" },
    { screen: "Performance", label: "Performance", icon: "performance" },
    { screen: "Admin", label: "Admin", icon: "admin" },
  ] as const,
});
export type PrimaryScreen = typeof primaryShellDefinition.navigation[number]["screen"];
