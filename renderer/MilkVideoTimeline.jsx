import React from 'react';
import timelineDocument from './milk-video-timeline.html?raw';

export default function MilkVideoTimeline({ label, style }) {
  return <iframe
    title={label || 'Mira Video Editor'}
    sandbox="allow-scripts allow-downloads"
    referrerPolicy="no-referrer"
    srcDoc={timelineDocument}
    className="block h-[72vh] min-h-[420px] w-full rounded-lg border-0"
    style={style}
  />;
}
