import { Section } from '@/components/Section/Section.tsx';

interface Props {
  label: string;
  value: string;
  tone: 'positive' | 'negative' | 'neutral';
}

export function KPISection(props: Props) {
  return (
    <Section class="h-full px-2 py-3 sm:p-4">
      <div class="w-full min-w-0 flex flex-col gap-1 text-center">
        <div class="text-xs text-(--color-txt-sec) uppercase tracking-wide">{props.label}</div>
        <div
          class={[
            'text-base sm:text-xl font-semibold tabular-nums whitespace-nowrap',
            {
              'text-(--color-sem-positive)': props.tone === 'positive',
              'text-(--color-sem-negative)': props.tone === 'negative',
            },
          ]}
        >
          {props.value}
        </div>
      </div>
    </Section>
  );
}
