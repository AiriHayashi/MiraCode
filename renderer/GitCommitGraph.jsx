import { useLocale } from "./i18n";
import React from 'react';

export default function GitCommitGraph({ commits }) {
  const { t: uiText } = useLocale();
  const rows = new Map(commits.map((commit, index) => [commit.hash, index]));
  const lanes = [];
  const edges = [];
  const points = [];
  let width = 28;
  commits.forEach((commit, index) => {
    let lane = lanes.indexOf(commit.hash);
    if (lane < 0) lane = lanes.length;
    const before = [...lanes];
    lanes.splice(lane, 1);
    const parents = commit.parents.filter(hash => rows.has(hash));
    parents.forEach((hash, position) => {
      if (!lanes.includes(hash)) lanes.splice(Math.min(lane + position, lanes.length), 0, hash);
    });
    const x = column => 10 + column * 14;
    const y = 15 + index * 30;
    const color = column => ['#497bc8', '#8f64c6', '#2a9271', '#bb7732'][column % 4];
    width = Math.max(width, x(Math.max(lane, lanes.length - 1)) + 10);
    before.forEach((hash, column) => {
      if (hash === commit.hash) return;
      edges.push({ x: x(column), y, next: x(lanes.indexOf(hash)), color: color(column) });
    });
    parents.forEach(hash => edges.push({ x: x(lane), y, next: x(lanes.indexOf(hash)), color: color(lanes.indexOf(hash)) }));
    points.push({ x: x(lane), y, color: color(lane) });
  });
  if (!commits.length) return <p>{uiText("ui.d0e3190a1f19")}</p>;
  return <div className="flex overflow-x-auto">
    <svg width={width} height={commits.length * 30} aria-hidden="true" className="shrink-0">
      {edges.map((edge, i) => <path key={i} d={`M ${edge.x} ${edge.y} C ${edge.x} ${edge.y + 15}, ${edge.next} ${edge.y + 15}, ${edge.next} ${edge.y + 30}`}
        fill="none" stroke={edge.color} strokeWidth="1.5" />)}
      {points.map((point, i) => <circle key={i} cx={point.x} cy={point.y} r="4" fill={point.color} />)}
    </svg>
    <ol className="min-w-0 flex-1">{commits.map(commit => <li key={commit.hash} className="flex h-[30px] items-center gap-2 whitespace-nowrap" title={commit.subject}>
      <code>{commit.hash.slice(0, 8)}</code>{commit.refs && <span className="mira-git-branch">{commit.refs}</span>}
      <span className="truncate">{commit.subject}</span>
    </li>)}</ol>
  </div>;
}
