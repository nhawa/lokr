'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Plus, Upload } from 'lucide-react';
import { stages, stageLabel, type Stage } from '../lib/workspace-data';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

type Application = { id: string; status: Stage; updatedAt: string; job: { title: string; company: string }; resume: { label: string; version: number } };

export function Dashboard() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Stage | ''>('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/v1/applications');
      if (!response.ok) throw new Error('Applications could not be loaded.');
      const result = await response.json() as { data: Application[] };
      setApplications(result.data);
    } catch {
      setError('Applications could not be loaded.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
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
  </>;
}
