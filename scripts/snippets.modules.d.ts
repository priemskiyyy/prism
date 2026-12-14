// Stand-ins for the reader's own modules and for SDKs a reader installs that
// this workspace does not. A script file, not a module, so each block declares
// a module instead of augmenting one. Keep them to what the examples use.
declare module "src/flags" {
  import type { FlagDefinition, Prism } from "@priemskiyyy/prism";

  export type AppContext = { userId: string; workspaceId: string };

  // The migration guide reads its flags by the camel-cased names a
  // LaunchDarkly or PostHog application already uses.
  export const definitions: {
    composer: FlagDefinition<boolean>;
    layout: FlagDefinition<"classic" | "split">;
    uploads: FlagDefinition<{ maxFiles: number }>;
    newComposer: FlagDefinition<boolean>;
    contactLimit: FlagDefinition<number>;
    inboxLayout: FlagDefinition<"classic" | "split">;
    uploadLimits: FlagDefinition<{ maxFiles: number }>;
  };

  export const flags: Prism<typeof definitions, AppContext>;
}

// The application most documentation pages assume. Its globals come from
// this internal name, which no page writes a file for.
declare module "@snippets/application" {
  import type { FlagAdapter, FlagDefinition, Prism } from "@priemskiyyy/prism";

  export type Plan = "free" | "pro" | "business" | "enterprise";
  export type Role = "owner" | "admin" | "member";
  export type AppContext = {
    userId: string;
    workspaceId: string;
    plan: Plan;
    role?: Role;
  };

  export const definitions: {
    composer: FlagDefinition<boolean>;
    layout: FlagDefinition<"classic" | "split">;
    uploads: FlagDefinition<{ maxFiles: number; maxMegabytes: number }>;
    checkout: FlagDefinition<boolean>;
    maxFiles: FlagDefinition<string>;
    betaPages: FlagDefinition<boolean>;
    payments: FlagDefinition<boolean>;
    maintenance: FlagDefinition<{
      message: string;
      severity: "info" | "warning";
    } | null>;
    realtime: FlagDefinition<boolean>;
    onboarding: FlagDefinition<boolean>;
  };

  export const adapter: FlagAdapter<AppContext>;
  export const flags: Prism<typeof definitions, AppContext>;
}

declare module "src/flags/flags" {
  export { definitions, flags } from "@snippets/application";
}

declare module "src/flags/definitions" {
  export { definitions } from "@snippets/application";
}

declare module "src/flags/inbox" {
  import type { FlagDefinition } from "@priemskiyyy/prism";

  export const inboxFlags: { layout: FlagDefinition<"classic" | "split"> };
}

declare module "src/flags/billing" {
  import type { FlagDefinition } from "@priemskiyyy/prism";

  export const billingFlags: { contactLimit: FlagDefinition<number> };
}

declare module "src/flags/experiments" {
  import type { FlagDefinition } from "@priemskiyyy/prism";

  export const experimentFlags: { checkout: FlagDefinition<boolean> };
}

declare module "src/launchdarkly" {
  import type { LDClient } from "@launchdarkly/js-client-sdk";
  import type { FlagDefinition, Prism } from "@priemskiyyy/prism";

  type AppContext = { userId: string; workspaceId: string };

  export const client: LDClient;

  export const flags: Prism<
    {
      composer: FlagDefinition<boolean>;
      layout: FlagDefinition<"classic" | "split">;
      uploads: FlagDefinition<{ maxFiles: number }>;
    },
    AppContext
  >;

  export const startFlags: (context: AppContext) => Promise<void>;
}

declare module "src/growthbook" {
  import type { GrowthBook } from "@growthbook/growthbook";

  export const client: GrowthBook;
}

declare module "src/posthog" {
  import type { FlagDefinition, Prism } from "@priemskiyyy/prism";

  export type AppContext = { userId: string; plan: "free" | "pro" };

  export const flags: Prism<
    {
      composer: FlagDefinition<boolean>;
      layout: FlagDefinition<"classic" | "split">;
      limits: FlagDefinition<{ maxFiles: number }>;
    },
    AppContext
  >;
}

declare module "src/flags/posthog" {
  export { resources } from "src/posthogResources";
}

declare module "src/posthogResources" {
  export const resources: {
    "new-composer": { flag: "new-composer"; select: "enabled" };
    layout: { flag: "inbox-layout"; select: "variant" };
  };
}

declare module "src/server" {
  import type { JsonValue } from "@priemskiyyy/prism";

  type AppContext = { userId: string; workspaceId: string };
  type User = { id: string };

  export const users: { find: (id: string) => Promise<User | undefined> };

  export const authorize: (
    request: Request,
    context: AppContext,
  ) => Promise<User>;

  export const evaluateFlags: (
    user: User,
    workspaceId: string,
  ) => Promise<Record<string, JsonValue>>;
}

declare module "src/analytics" {
  export const track: (
    event: string,
    properties: Record<string, unknown>,
  ) => void;
}

declare module "src/experiments" {
  export const exposeInboxLayout: () => void;
}

declare module "src/LayoutExposure" {
  export const LayoutExposure: () => null;
}

declare module "src/acme" {
  import type { FlagAdapter } from "@priemskiyyy/prism";
  import type { AcmeClient, AcmeUser } from "@acme/sdk";

  export type AcmeOptions<C> = {
    client: AcmeClient;
    user: (context: C) => AcmeUser;
  };

  export const acme: <C>(options: AcmeOptions<C>) => FlagAdapter<C>;
}

declare module "src/readValues" {
  import type { DeclaredFlag, Evaluations } from "@priemskiyyy/prism";
  import type { AcmeClient } from "@acme/sdk";

  export const readValues: (
    client: AcmeClient,
    flags: DeclaredFlag[],
  ) => Evaluations;
}

declare module "src/testing/createFakeAcmeClient" {
  import type { AcmeClient } from "@acme/sdk";

  export const createFakeAcmeClient: (
    valuesByUser: Record<string, Record<string, unknown>>,
  ) => AcmeClient;
}

declare module "*.vue" {
  import type { DefineComponent } from "vue";

  const component: DefineComponent;
  export default component;
}

// The provider SDK the adapter guide wraps.
declare module "@acme/sdk" {
  export type AcmeUser = { id: string; plan: string };

  export type AcmeClient = {
    setUser: (user: AcmeUser) => Promise<void>;
    allValues: () => Record<string, unknown>;
    on: (event: "change", listener: () => void) => void;
    off: (event: "change", listener: () => void) => void;
    close: () => Promise<void>;
  };

  export const createClient: (clientKey: string) => AcmeClient;
}

// The SDK's own `LDFlagValue` is `any`; the migration guide renders primitives.
declare module "launchdarkly-react-client-sdk" {
  type LDFlagValue = boolean | number | string;

  export const useFlags: () => Record<string, LDFlagValue>;

  export const useLDClient: () =>
    | { variation: (key: string, defaultValue?: LDFlagValue) => LDFlagValue }
    | undefined;
}

declare module "expo" {
  import type { ComponentType } from "react";

  export const registerRootComponent: (component: ComponentType) => void;
}

// OpenFeature providers the documentation names, which no package here uses.
declare module "@openfeature/ofrep-provider" {
  import type { Provider } from "@openfeature/server-sdk";

  export const OFREPProvider: new (options: {
    baseUrl: string;
    headers?: [string, string][];
  }) => Provider;
}

declare module "@openfeature/ofrep-web-provider" {
  import type { Provider } from "@openfeature/web-sdk";

  export const OFREPWebProvider: new (options: { baseUrl: string }) => Provider;
}

declare module "@openfeature/flagd-web-provider" {
  import type { Provider } from "@openfeature/web-sdk";

  export const FlagdWebProvider: new (options: {
    host: string;
    tls?: boolean;
  }) => Provider;
}

declare module "@openfeature/flagsmith-client-provider" {
  import type { Provider } from "@openfeature/web-sdk";

  export const FlagsmithClientProvider: new (options: {
    environmentID: string;
  }) => Provider;
}
