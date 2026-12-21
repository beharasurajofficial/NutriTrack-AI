import React from "react";

export function StreakMotion(){
  return <span className="streak-symbol" aria-hidden="true">
    <svg className="streak-motion" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <g className="streak-scene streak-run">
        <circle cx="18" cy="5" r="2.6"/><path d="m16 9-5 9 6 2"/>
        <g className="run-arm"><path d="m15 10 6 5 5-1"/></g><g className="run-arm-back"><path d="m15 10-7 3-4-3"/></g>
        <g className="run-leg"><path d="m12 18 9 4-5 7"/></g><g className="run-leg-back"><path d="m12 18-4 9H2"/></g>
      </g>
      <g className="streak-scene streak-walk">
        <circle cx="16" cy="5" r="2.6"/><path d="m15 9 1 11"/>
        <g className="walk-arm"><path d="m15 10 6 6 4 1"/></g><g className="walk-arm-back"><path d="m15 10-5 7-4 2"/></g>
        <g className="walk-leg"><path d="m16 20 7 9h3"/></g><g className="walk-leg-back"><path d="m16 20-7 9H6"/></g>
      </g>
      <g className="streak-scene streak-gym">
        <circle cx="16" cy="5" r="2.6"/><path d="M16 9v10m0 0-5 10m5-10 5 10"/>
        <g className="gym-arm-left"><path d="M16 11 9 15 6 11M3 8v6m6-6v6M3 11h6"/></g>
        <g className="gym-arm-right"><path d="m16 11 7 4 3-4m-3-3v6m6-6v6m-6-3h6"/></g>
      </g>
    </svg>
  </span>;
}
