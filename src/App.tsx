import React, { useMemo } from 'react';
import { Zap } from 'lucide-react';
import { getBundledAustriaSnapshot } from './services/openf1';

export const App: React.FC = () => {
  const bundle = useMemo(() => getBundledAustriaSnapshot(), []);
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <Zap size={17} color="#fff" fill="#fff" />
            </div>
            <div>
              <div className="brand-title">
                APEX<span>WALL</span>
              </div>
              <div className="brand-sub">F1 Telemetry Studio</div>
            </div>
          </div>
          <span className="live-badge snapshot">
            <span className="pulse-dot" />
            {bundle.session.year} {bundle.session.country_name} GP · {bundle.drivers.length} Drivers Ready
          </span>
        </div>
      </header>
      <main className="main-container">
        <div className="panel panel-carbon">
          <div className="panel-title">
            <span className="accent-bar" />
            <span>OpenF1 Telemetry Core Ready ({bundle.laps.length} laps loaded)</span>
          </div>
        </div>
      </main>
    </div>
  );
};

export default App;
