// Names a documentation example may use without declaring them. They stand
// for the reader's own application, which Vite builds.
/// <reference types="vite/client" />
import type { Provider } from "@openfeature/web-sdk";
import type {
  Evaluations,
  FlagAdapter,
  FlagKey,
  JsonValue,
} from "@priemskiyyy/prism";
import type { RealtimeClient } from "@priemskiyyy/simulcast";
import type { HttpRequest } from "@priemskiyyy/prism-http";
import type { Root } from "react-dom/client";
import type {
  AppContext as Context,
  Plan as PlanName,
  Role,
  adapter as appAdapter,
  definitions as appDefinitions,
  flags as appFlags,
} from "@snippets/application";

type RouteResult = boolean | string | undefined;
type Component = (props: { maxFiles?: number }) => null;

declare global {
  type AppContext = Context;
  type Plan = PlanName;
  const adapter: typeof appAdapter;
  const definitions: typeof appDefinitions;
  const flags: typeof appFlags;
  /** The application's own client for its backend. */
  const api: {
    evaluateFlags: <C>(request: HttpRequest<C>) => Promise<Evaluations>;
    fetchFlags: (
      body: { context: unknown; keys: string[] },
      options: { signal: AbortSignal },
    ) => Promise<{ flags: { key: string; value: JsonValue }[] }>;
    launchDarklyHash: (context: { userId: string }) => Promise<string>;
    upgradePlan: (workspaceId: string) => Promise<void>;
  };
  const analytics: {
    track: (event: string, properties: Record<string, unknown>) => void;
    addContext: (properties: () => Record<string, unknown>) => void;
  };
  type Membership = {
    role: Role;
    workspace: { id: string; plan: Plan };
  };
  const developmentValues: Record<string, JsonValue>;
  type User = { id: string; workspaceId: string; plan: Plan };
  /** The client of the provider SDK a custom adapter wraps. */
  type ProviderClient = {
    on: (event: "change", listener: () => void) => void;
    off: (event: "change", listener: () => void) => void;
    identify: (context: unknown) => Promise<void>;
    allFlags: () => Record<string, unknown>;
  };
  /** A test double of the provider SDK, with the adapter under test. */
  const createFakeClient: () => ProviderClient & { close: () => void };
  const myProvider: <C>(options: {
    client: ProviderClient;
    context: (context: C) => unknown;
  }) => FlagAdapter<C>;
  /** The OpenFeature provider the application configured. */
  const provider: Provider;
  const realtime: RealtimeClient & { disconnect: () => void };
  const root: Root;
  const getSession: () => Promise<AppContext>;
  const session: AppContext;
  const otherFlags: typeof appFlags;
  const createRuntime: (environment: string) => typeof appFlags;
  const renderApplication: () => void;
  const navigate: (path: string) => void;
  /** Creates the Prism of one server request. */
  const createFlags: () => typeof appFlags;
  const getContext: (request: Request) => Promise<AppContext>;
  const renderPage: (html: string, flags: Record<string, unknown>) => string;
  const subscribeToFlagChanges: (
    context: AppContext,
    refresh: () => void,
  ) => () => void;
  const router: {
    beforeEach: (
      guard: (to: {
        meta: { beta?: boolean; flag?: FlagKey<typeof appDefinitions> };
      }) => RouteResult | Promise<RouteResult>,
    ) => void;
  };
  const logger: {
    warn: (message: string, details: Record<string, unknown>) => void;
  };
  const App: Component;
  const Application: Component;
  const Inbox: Component;
  const Composer: Component;
  const Checkout: Component;
  const PaymentsPaused: Component;
  const Banner: (props: { tone: "info" | "warning"; children: string }) => null;
  const ClassicComposer: Component;
  const NewComposer: Component;
  const WorkspaceView: (props: { workspaceId: string }) => null;
  const RichEditor: Component;
  const PlainEditor: Component;
  const InboxSkeleton: Component;
  const SplitInbox: Component;
  const ClassicInbox: Component;
  const Conversations: Component;
}
