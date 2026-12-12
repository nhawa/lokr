'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Plus, Upload } from 'lucide-react';
import { stages, stageLabel, type Stage } from '../lib/workspace-data';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

type Application = { id: string; status: Stage; updatedAt: string; job: { title: string; company: string }; resume: { label: string; version: number } };
type DashboardData = {
  activity: { id: string; applicationId: string; type: string; oldStatus: Stage | null; newStatus: Stage | null; note: string | null; createdAt: string; job: { title: string; company: string } }[];
  tasks: { applicationId: string; text: string; dueAt: string | null; job: { title: string; company: string } }[];
};

export function Dashboard() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Stage | ''>('');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState(false);
  const loadDashboard = useCallback(async (signal?: AbortSignal) => {
    setDashboardLoading(true); setDashboardError(false);
    try {
      const response = await fetch('/api/v1/dashboard', { signal });
      if (!response.ok) throw new Error('Dashboard activity could not be loaded.');
      const result = await response.json() as DashboardData;
      if (!signal?.aborted) setDashboard(result);
    } catch {
      if (!signal?.aborted) setDashboardError(true);
    } finally { if (!signal?.aborted) setDashboardLoading(false); }
  }, []);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/v1/applications', { signal });
      if (!response.ok) throw new Error('Applications could not be loaded.');
      const result = await response.json() as { data: Application[] };
      if (!signal?.aborted) setApplications(result.data);
    } catch {
      if (!signal?.aborted) setError('Applications could not be loaded.');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void load(controller.signal); void loadDashboard(controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load, loadDashboard]);
  const counts = Object.fromEntries(stages.map(([status]) => [status, 0])) as Record<Stage, number>;
  for (const application of applications) counts[application.status]++;
  const recent = applications.filter(item => !selected || item.status === selected).slice(0, 5);
  return <>
    <header className="page-heading"><div><h1>Overview</h1><p className="finding">Your saved applications and their progress.</p></div><div className="heading-actions"><Button variant="secondary" asChild><a href="#/cv/upload"><Upload size={16} />Upload CV</a></Button><Button asChild><a href="#/jobs/new"><Plus size={16} />Add job</a></Button></div></header>
    {loading ? <p role="status">Loading dashboard…</p> : error ? <div role="alert"><p>{error}</p><Button variant="secondary" onClick={() => void load()}>Retry</Button></div> : <>
      <div className="kpi-strip" aria-label="Application counts">{[['Saved applications', counts.saved], ['Applications', applications.length], ['Interviews', counts.interview], ['Offers', counts.offer]].map(([name, value]) => <a href="#/applications" className="kpi" key={name}><span>{name}</span><strong className="num">{value}</strong></a>)}</div>
      <div className="split-4-8">
        <Card id="dashboard-pipeline"><CardHeader><CardTitle>Application pipeline</CardTitle><Button variant="ghost" asChild><a href="#/applications">View all <ArrowRight size={14} /></a></Button></CardHeader><CardContent><div className="item-list">{stages.map(([status, label]) => <button key={status} type="button" className="list-item" aria-pressed={selected === status} onClick={() => setSelected(current => current === status ? '' : status)}><span>{label}</span><strong className="num">{counts[status]}</strong></button>)}</div></CardContent></Card>
        <Card id="dashboard-recent-applications"><CardHeader><CardTitle>Recently updated applications</CardTitle><Button variant="ghost" asChild><a href="#/applications">View all <ArrowRight size={14} /></a></Button></CardHeader><CardContent>{recent.length ? <div className="item-list">{recent.map(item => <a className="list-item" href={`#/applications/${encodeURIComponent(item.id)}`} key={item.id}><span className="list-item-copy"><b>{item.job.title}</b><small>{item.job.company} · {item.resume.label} v{item.resume.version}</small></span><span className="pill">{stageLabel(item.status)}</span><time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleDateString()}</time><ArrowRight size={16} /></a>)}</div> : <div className="blank">{applications.length ? 'No applications match this stage.' : 'No applications yet. Create one from a saved job.'}</div>}</CardContent></Card>
      </div>
    </>}
    <div className="split-4-8">
      <Card id="dashboard-tasks"><CardHeader><CardTitle>Next actions</CardTitle></CardHeader><CardContent>
        {dashboardLoading ? <p role="status">Loading activity and next actions…</p> : dashboardError ? <div role="alert"><p>Activity and next actions could not be loaded.</p><Button variant="secondary" onClick={() => void loadDashboard()}>Retry activity and next actions</Button></div> : dashboard && (dashboard.tasks.length ? <div className="item-list">{dashboard.tasks.map(task => <a className="list-item" href={`#/applications/${encodeURIComponent(task.applicationId)}`} key={task.applicationId}><span className="list-item-copy"><b>{task.text}</b><small>{task.job.title} · {task.job.company}</small>{task.dueAt ? <small>Due <time dateTime={task.dueAt}>{new Date(task.dueAt).toLocaleString()}</time></small> : <small>No due date</small>}</span><ArrowRight size={16} /></a>)}</div> : <div className="blank">No next actions yet. Add one to an application.</div>)}
      </CardContent></Card>
      <Card id="dashboard-activity"><CardHeader><CardTitle>Recent activity</CardTitle></CardHeader><CardContent>
        {!dashboardLoading && !dashboardError && dashboard && (dashboard.activity.length ? <div className="item-list">{dashboard.activity.map(item => <a className="list-item" href={`#/applications/${encodeURIComponent(item.applicationId)}`} key={item.id}><span className="list-item-copy"><b>{item.job.title} · {item.job.company}</b><small>{item.oldStatus && item.newStatus ? `${stageLabel(item.oldStatus)} → ${stageLabel(item.newStatus)}` : item.newStatus ? `Status: ${stageLabel(item.newStatus)}` : item.type.replaceAll('_', ' ')}</small>{item.note && <small>{item.note}</small>}<small><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></small></span><ArrowRight size={16} /></a>)}</div> : <div className="blank">No recent activity yet.</div>)}
        {(dashboardLoading || dashboardError) && <p>{dashboardLoading ? 'Loading activity…' : 'Activity unavailable.'}</p>}
      </CardContent></Card>
    </div>
  </>;
}
