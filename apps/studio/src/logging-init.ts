import { installGlobalLogging } from "./logging";
// Run before App's dependency tree, including module initialization failures.
installGlobalLogging();
