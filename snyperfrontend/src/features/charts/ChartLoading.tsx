import { memo } from 'react';

export const ChartsPageSkeleton = memo(function ChartsPageSkeleton({ admin = false }: { admin?: boolean }) {
  const title = admin ? 'Admin Charts' : 'Charts';
  return <div className="analysis-workspace charts-page-skeleton">
    <h1 className="sr-only">{title}</h1>
    <div className="analysis-chart-grid">
      <div className="chart-workspace chart-workspace-focused">
        <div className="instrument-selector charts-skeleton-pairs" aria-hidden="true">
          <div className="instrument-pairs">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(pair => <span key={pair}><i /><i /></span>)}
          </div>
          <span className="charts-skeleton-search"><i /><i /></span>
        </div>
        <ChartSkeleton frame label={`Loading ${title.toLowerCase()}…`} />
      </div>
      <div className="analysis-jump charts-skeleton-jump" aria-hidden="true"><i /></div>
      <div className={`analysis-rail${admin ? ' analysis-admin-rail' : ''}`} aria-hidden="true">
        <div className="analysis-panel analysis-market-summary">
          <div className="chart-instrument charts-skeleton-quote">
            <div className="chart-instrument-identity"><i /><span><i /><i /></span></div>
            <div className="chart-instrument-status"><i /><i /></div>
            <div className="chart-instrument-price"><i /><i /></div>
          </div>
        </div>
        <div className="analysis-panel analysis-setup-panel">
          <div className="setup-panel-heading"><h2>{admin ? 'Setup workspace' : 'Trade setup'}</h2></div>
          <div className="setup-panel-body charts-skeleton-setup">
            <i /><i /><i />
          </div>
        </div>
      </div>
    </div>
  </div>;
});

export const ChartSkeleton = memo(function ChartSkeleton({ label, frame = false, tools = frame, plotOnly = false }: { label: string; frame?: boolean; tools?: boolean; plotOnly?: boolean }) {
  const content = <div className="chart-skeleton" data-tools={tools || undefined} data-plot-only={plotOnly || undefined}>
    {tools && <div className="chart-skeleton-toolbar" aria-hidden="true"><i /><i /><i /><i /></div>}
    {tools && <div className="chart-skeleton-drawings" aria-hidden="true"><i /><i /><i /><i /><i /></div>}
    <div className="chart-skeleton-plot">
      <p role="status">{label}</p>
    </div>
    {!plotOnly && <>
      <div className="chart-skeleton-price-axis" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
      <div className="chart-skeleton-time-axis" aria-hidden="true"><i /><i /><i /><i /><i /></div>
    </>}
  </div>;
  return frame ? <div className="market-frame chart-loading-frame">
    <div className="chart-loading-area" data-chart-area>{content}</div>
  </div> : content;
});

export const SetupSkeleton = memo(function SetupSkeleton({ label = 'Opening setup…' }: { label?: string }) {
  return <div className="setup-skeleton" role="status">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true"><i /><i /><i /><i /></div>
  </div>;
});

