import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Switch } from '../components/ui/switch';
import { tokens } from '../generated/tokens';
import { Guidelines } from './parts';

type ColorKey = keyof typeof tokens.color.dark;

const CORE_SWATCHES: Array<{ name: string; tokenKey: ColorKey; className: string }> = [
  { name: 'Primary', tokenKey: 'primary', className: 'bg-primary' },
  { name: 'Secondary', tokenKey: 'secondary', className: 'border bg-secondary' },
  { name: 'Accent', tokenKey: 'accent', className: 'border bg-accent' },
];

const SURFACE_SWATCHES: Array<{ name: string; tokenKey: ColorKey; className: string }> = [
  { name: 'Background', tokenKey: 'background', className: 'border bg-background' },
  { name: 'Sidebar', tokenKey: 'sidebar', className: 'border bg-sidebar' },
  { name: 'Card', tokenKey: 'card', className: 'border bg-card' },
  { name: 'Popover', tokenKey: 'popover', className: 'border bg-popover' },
  { name: 'Muted', tokenKey: 'muted', className: 'border bg-muted' },
  { name: 'Foreground', tokenKey: 'foreground', className: 'bg-foreground' },
  { name: 'Muted text', tokenKey: 'mutedForeground', className: 'bg-muted-foreground' },
  { name: 'Border', tokenKey: 'border', className: 'bg-border' },
  { name: 'Field border', tokenKey: 'input', className: 'border-2 border-input bg-background' },
  { name: 'Input surface', tokenKey: 'inputSurface', className: 'bg-input-surface' },
  { name: 'Focus ring', tokenKey: 'ring', className: 'bg-ring' },
];

const SEMANTIC_SWATCHES: Array<{ name: string; tokenKey: ColorKey; className: string }> = [
  { name: 'Destructive', tokenKey: 'destructive', className: 'bg-destructive' },
  { name: 'Chart 1 · Indigo', tokenKey: 'chart1', className: 'bg-chart-1' },
  { name: 'Chart 2 · Emerald', tokenKey: 'chart2', className: 'bg-chart-2' },
  { name: 'Chart 3 · Amber', tokenKey: 'chart3', className: 'bg-chart-3' },
  { name: 'Chart 4 · Sky', tokenKey: 'chart4', className: 'bg-chart-4' },
  { name: 'Chart 5 · Rose', tokenKey: 'chart5', className: 'bg-chart-5' },
];

const TYPE_SCALE = [
  { label: 'Page title', meta: '28px · 600', className: 'text-page-title font-semibold tracking-tight' },
  { label: 'Heading', meta: '24px · 600', className: 'text-heading font-semibold tracking-tight' },
  { label: 'Body', meta: '14px · 400', className: 'text-body' },
  { label: 'Control', meta: '13px · 500', className: 'text-control font-medium' },
  { label: 'Label', meta: '11px · 500', className: 'text-label font-medium tracking-label' },
  { label: 'Metadata', meta: '12px · 400', className: 'text-meta text-muted-foreground' },
  { label: 'Micro metadata', meta: '10px · 400', className: 'text-micro font-mono text-muted-foreground' },
] as const;

const SPACING_SCALE = [
  { label: '4px', token: 'space-1', className: 'w-1' },
  { label: '8px', token: 'space-2', className: 'w-2' },
  { label: '12px', token: 'space-3', className: 'w-3' },
  { label: '16px', token: 'space-4', className: 'w-4' },
  { label: '20px', token: 'space-5', className: 'w-5' },
  { label: '24px', token: 'space-6', className: 'w-6' },
  { label: '32px', token: 'space-8', className: 'w-8' },
  { label: '40px', token: 'space-10', className: 'w-10' },
  { label: '48px', token: 'space-12', className: 'w-12' },
] as const;

function Swatch({
  name,
  tokenKey,
  className,
}: {
  name: string;
  tokenKey: ColorKey;
  className: string;
}) {
  return (
    <div className="space-y-2">
      <div className={`h-14 rounded-lg ${className}`} />
      <div>
        <p className="text-sm font-medium leading-tight">{name}</p>
        <p className="mt-0.5 font-mono text-label text-muted-foreground">
          {tokens.color.dark[tokenKey]} / {tokens.color.light[tokenKey]}
        </p>
      </div>
    </div>
  );
}

export function OverviewPage() {
  return (
    <div className="space-y-5">
      <section className="rounded-xl border bg-card p-5 text-card-foreground">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Core palette — Obsidiana Linear
          </h2>
          <span className="font-mono text-xs text-muted-foreground">
            Dark / Light hex
          </span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {CORE_SWATCHES.map((swatch) => (
            <Swatch key={swatch.name} {...swatch} />
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5 text-card-foreground">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Typography — Inter &amp; JetBrains Mono
          </h2>
          <div className="mt-4 space-y-3">
            {TYPE_SCALE.slice(0, 5).map((entry) => (
              <div
                key={entry.label}
                className="flex items-baseline justify-between gap-4"
              >
                <p className={entry.className}>{entry.label}</p>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {entry.meta}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-5 rounded-lg border bg-muted/50 px-3.5 py-2.5 font-mono text-xs text-muted-foreground">
            <div className="flex justify-between">
              <span>TABULAR METRIC</span>
              <span className="font-medium text-foreground">R$ 12.480,00</span>
            </div>
            <div className="mt-1 flex justify-between">
              <span>FOCUS SESSION</span>
              <span className="font-medium text-foreground">25:00 · 94.2%</span>
            </div>
          </div>
        </section>

        <section className="rounded-xl border bg-card p-5 text-card-foreground">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            In use — Tactical workspace card
          </h2>
          <Card className="mt-4">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Q2 Operations Sprint</CardTitle>
                <Badge>Active</Badge>
              </div>
              <CardDescription>
                Structured dark graphite surface with crisp indigo emphasis.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="overview-name">Next tactical action</Label>
                <Input
                  id="overview-name"
                  placeholder="Review milestone deliverables"
                />
              </div>
              <div className="flex items-center gap-2.5">
                <Switch defaultChecked id="overview-notify" />
                <Label htmlFor="overview-notify">
                  Require human confirmation
                </Label>
                <Badge variant="secondary" className="ml-auto font-mono">
                  v1.1
                </Badge>
              </div>
            </CardContent>
            <CardFooter className="gap-2">
              <Button>Confirm action</Button>
              <Button variant="outline">Cancel</Button>
            </CardFooter>
          </Card>
        </section>
      </div>

      <section className="space-y-4 rounded-xl border bg-card p-5 text-card-foreground">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Core controls
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Badge>Indigo</Badge>
          <Badge variant="secondary">Graphite</Badge>
          <Badge variant="outline">Hairline</Badge>
        </div>
      </section>
    </div>
  );
}

export function ColorsPage() {
  return (
    <div className="space-y-8 rounded-xl border bg-card p-6 text-card-foreground">
      <section className="space-y-4">
        <div>
          <h2 className="font-semibold">Core palette</h2>
          <p className="text-sm text-muted-foreground">
            Primary indigo drives key actions and active navigation; secondary
            and accent handle supporting surfaces and hover states.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {CORE_SWATCHES.map((swatch) => (
            <Swatch key={swatch.name} {...swatch} />
          ))}
        </div>
      </section>

      <section className="space-y-4 border-t pt-6">
        <div>
          <h2 className="font-semibold">Surfaces, ink, and dividers</h2>
          <p className="text-sm text-muted-foreground">
            Obsidian graphite elevation steps in dark mode paired with cool
            architectural slate surfaces in light mode.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {SURFACE_SWATCHES.map((swatch) => (
            <Swatch key={swatch.name} {...swatch} />
          ))}
        </div>
      </section>

      <section className="space-y-4 border-t pt-6">
        <div>
          <h2 className="font-semibold">Semantic status and chart roles</h2>
          <p className="text-sm text-muted-foreground">
            Restrained emerald, amber, sky, and rose tones for status signals
            and multi-series charts.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {SEMANTIC_SWATCHES.map((swatch) => (
            <Swatch key={swatch.name} {...swatch} />
          ))}
        </div>
      </section>

      <section className="space-y-3 border-t pt-6">
        <h2 className="font-semibold">Color usage guidelines</h2>
        <Guidelines
          items={[
            {
              kind: 'do',
              text: 'Pair semantic color with text, an icon, or an explicit state label so meaning never relies on color alone.',
            },
            {
              kind: 'do',
              text: 'Use low-contrast hairline borders for quiet grouping and highlight borders only on hover, selection, or focus.',
            },
            {
              kind: 'dont',
              text: 'Use pure #000000 black or pure #FFFFFF glare for full-page backgrounds, or unmotivated saturated accents.',
            },
          ]}
        />
      </section>
    </div>
  );
}

export function FontsPage() {
  return (
    <div className="space-y-8 rounded-xl border bg-card p-6 text-card-foreground">
      <section className="grid gap-6 md:grid-cols-2">
        <div>
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            UI &amp; headings — Inter
          </h2>
          <p className="mt-3 text-3xl font-bold tracking-tight">
            Calm precision, tactical clarity.
          </p>
          <p className="mt-2 text-body text-muted-foreground">
            Inter (weights 400–700) provides crisp optical clarity across dense
            workspace lists, dialogs, and KPI summaries on PC and iPad.
          </p>
        </div>

        <div>
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Metrics &amp; metadata — JetBrains Mono
          </h2>
          <p className="mt-3 font-mono text-2xl font-medium">
            01:45:00 · R$ 4.820,50
          </p>
          <p className="mt-2 text-body text-muted-foreground">
            JetBrains Mono with tabular numerals keeps financial figures,
            timers, FSRS intervals, and timestamps vertically aligned.
          </p>
        </div>
      </section>

      <section className="space-y-4 border-t pt-6">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Type scale
        </h2>
        {TYPE_SCALE.map((entry) => (
          <div
            key={entry.label}
            className="grid items-baseline gap-2 sm:grid-cols-[120px_1fr]"
          >
            <div>
              <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {entry.label}
              </span>
              <span className="font-mono text-label text-muted-foreground">
                {entry.meta}
              </span>
            </div>
            <p className={entry.className}>
              Prioritize the next tactical action without visual noise.
            </p>
          </div>
        ))}
      </section>

      <section className="space-y-3 border-t pt-6">
        <h2 className="font-semibold">Typography guidelines</h2>
        <Guidelines
          items={[
            {
              kind: 'do',
              text: 'Use JetBrains Mono with tabular numerals whenever comparing financial amounts, durations, or dates.',
            },
            {
              kind: 'do',
              text: 'Keep headings compact and direct; use the semantic body and metadata styles for supporting copy.',
            },
            {
              kind: 'dont',
              text: 'Apply wide letter-spacing to body paragraphs or mix decorative fonts into operational views.',
            },
          ]}
        />
      </section>
    </div>
  );
}

export function LayoutPage() {
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-6 text-card-foreground">
          <h2 className="font-semibold">4px spacing rhythm</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Base step is 0.25rem (4px). Related groups use 8–12px, distinct
            panels use 16–24px, and section transitions use 24–32px.
          </p>
          <div className="mt-6 space-y-3">
            {SPACING_SCALE.map((space) => (
              <div key={space.label} className="flex items-center gap-4">
                <span className="w-16 font-mono text-xs text-muted-foreground">
                  {space.token}
                </span>
                <span className="w-10 font-mono text-xs text-foreground">
                  {space.label}
                </span>
                <div
                  className={`h-3 rounded-sm bg-primary ${space.className}`}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border bg-card p-6 text-card-foreground">
          <h2 className="font-semibold">Corner radii</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Derived from the 0.5rem (8px) base token for consistent controls,
            cards, and larger panels.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-4">
            {[
              { label: 'Small · 4px', role: 'Badges & inline tags', className: 'rounded-sm' },
              { label: 'Medium · 6px', role: 'Buttons & inputs', className: 'rounded-md' },
              { label: 'Large · 8px', role: 'Compact cards', className: 'rounded-lg' },
              { label: 'Extra large · 12px', role: 'Panels & dialogs', className: 'rounded-xl' },
            ].map((radius) => (
              <div
                key={radius.label}
                className={`flex h-24 flex-col justify-end border bg-muted p-3.5 ${radius.className}`}
              >
                <span className="text-xs font-medium">{radius.label}</span>
                <span className="text-label text-muted-foreground">
                  {radius.role}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="rounded-xl border bg-card p-6 text-card-foreground">
        <h2 className="mb-3 font-semibold">PC &amp; iPad ergonomics</h2>
        <Guidelines
          items={[
            {
              kind: 'do',
              text: 'Keep interactive controls at 36px–40px height so both desktop pointers and iPad touch targets feel effortless.',
            },
            {
              kind: 'do',
              text: 'Maintain a two-zone cockpit rhythm (primary workflow + contextual inspector) with symmetric 4-column desktop / 2x2 tablet KPI grids.',
            },
            {
              kind: 'dont',
              text: 'Collapse desktop workspaces into phone-style bottom tab bars or rely on continuous decorative motion.',
            },
          ]}
        />
      </section>
    </div>
  );
}
