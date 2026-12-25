import { createFileRoute } from '@tanstack/solid-router';
import { WeatherWidget } from '@/domain/weather/WeatherWidget.tsx';
import { LOCATION_MOESSINGEN, LOCATION_OBERNHEIM, LOCATION_TUEBINGEN } from '@/domain/weather/model/model.ts';
import { PageContent } from '@/components/PageContent/PageContent.tsx';
import { Grid } from '@/components/Grid/Grid.tsx';
import { Section } from '@/components/Section/Section.tsx';

export const Route = createFileRoute('/')({
  component: Overview,
});

function Overview() {
  return (
    <PageContent>
      <Grid minItemWidth="18rem">
        <Section>
          <WeatherWidget location={LOCATION_MOESSINGEN} />
        </Section>
        <Section>
          <WeatherWidget location={LOCATION_OBERNHEIM} />
        </Section>
        <Section>
          <WeatherWidget location={LOCATION_TUEBINGEN} />
        </Section>
      </Grid>
    </PageContent>
  );
}
