import { ImperadorLogo } from '../components/imperador-logo';
import { Guidelines } from './parts';

export function BrandLogoPage() {
  const base = import.meta.env.BASE_URL;

  return (
    <div className="space-y-6">
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[#232838] bg-[#0B0D12] p-6 text-[#ECEFF6]">
          <p className="text-xs font-medium uppercase tracking-wide text-[#8D96AB]">
            Dark surface — Obsidiana Linear
          </p>
          <div className="mt-6 flex items-center justify-center rounded-lg border border-[#232838] bg-[#12151E] py-10">
            <img
              src={`${base}imperador-logo-dark.svg`}
              alt="Imperador geometric mark (dark)"
              width={64}
              height={64}
              className="h-16 w-16"
            />
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-[#232838] pt-4">
            <ImperadorLogo
              variant="dark"
              subtitle="Cockpit Tático"
              size={34}
            />
            <span className="font-mono text-xs text-[#8D96AB]">
              #0B0D12 / #6366F1
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-[#DDE2EC] bg-[#F8F9FB] p-6 text-[#0F1219]">
          <p className="text-xs font-medium uppercase tracking-wide text-[#5A647A]">
            Light surface — Architectural Slate
          </p>
          <div className="mt-6 flex items-center justify-center rounded-lg border border-[#DDE2EC] bg-[#FFFFFF] py-10">
            <img
              src={`${base}imperador-logo-light.svg`}
              alt="Imperador geometric mark (light)"
              width={64}
              height={64}
              className="h-16 w-16"
            />
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-[#DDE2EC] pt-4">
            <ImperadorLogo
              variant="light"
              subtitle="Cockpit Tático"
              size={34}
            />
            <span className="font-mono text-xs text-[#5A647A]">
              #F8F9FB / #4F46E5
            </span>
          </div>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-6 text-card-foreground">
        <h2 className="text-sm font-semibold">Scale and lockups</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The emblem remains crisp from 24px rail icons to 48px workspace headers.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-8">
          <ImperadorLogo size={24} showWordmark={false} />
          <ImperadorLogo size={32} />
          <ImperadorLogo size={40} subtitle="Obsidiana Linear" />
        </div>
      </section>

      <section className="rounded-xl border bg-card p-6 text-card-foreground">
        <h2 className="mb-4 text-sm font-semibold">Usage guidelines</h2>
        <Guidelines
          items={[
            {
              kind: 'do',
              text: 'Pair the dark mark with obsidian graphite surfaces and the light mark with architectural slate surfaces.',
            },
            {
              kind: 'do',
              text: 'Keep at least 8px of breathing room around the emblem in navigation rails and headers.',
            },
            {
              kind: 'dont',
              text: 'Recolor the indigo keystone with unmotivated saturated accents or stretch the geometric proportions.',
            },
          ]}
        />
      </section>
    </div>
  );
}
