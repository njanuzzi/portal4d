import { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, ChevronUp, BookOpen, PenLine, Clock, Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Card, CardBody } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageSpinner } from '../../components/ui/Spinner';
import { formatDateLong, todayISO } from '../../lib/format';
import { downloadCsv } from '../../lib/schemaCsv';
import { EvolutionChart, type EvolutionPoint } from '../../components/client/EvolutionChart';
import type { Profile, DiaryEntry, EntryAnswer, DiaryQuestion, Diary, DayNote } from '../../lib/database.types';

interface EntryWithDetails extends DiaryEntry {
  diary: Diary;
  answers: (EntryAnswer & { question: DiaryQuestion })[];
}

interface NoteEmotion { label: string; intensity: number; }

const EMOTION_EMOJIS: Record<string, string> = {
  Alegria: '😊', Tristeza: '😢', Raiva: '😠', Medo: '😨',
  Ansiedade: '😰', Calma: '😌', Culpa: '😣', Vergonha: '😳',
  Amor: '❤️', Frustração: '😤', Tédio: '😑', Gratidão: '🙏',
  Solidão: '😞', Esperança: '✨',
};

function formatTime(isoString: string) {
  const d = new Date(isoString);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function toLocalISODate(isoString: string) {
  const d = new Date(isoString);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type Tab = 'diary' | 'notes';
type Period = '30d' | 'this_month' | 'last_month' | 'all';

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: '30d', label: 'Últimos 30 dias' },
  { value: 'this_month', label: 'Este mês' },
  { value: 'last_month', label: 'Mês passado' },
  { value: 'all', label: 'Tudo' },
];

// Datas de diário são "YYYY-MM-DD" (sem hora) — comparar como string evita
// qualquer problema de fuso horário que surgiria convertendo pra Date.
function periodRange(period: Period): { start: string | null; end: string | null } {
  const today = todayISO();
  if (period === 'all') return { start: null, end: null };
  if (period === '30d') {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() - 30);
    return { start: d.toISOString().split('T')[0], end: today };
  }
  const now = new Date(`${today}T00:00:00`);
  const monthOffset = period === 'last_month' ? -1 : 0;
  const start = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0);
  const toISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { start: toISO(start), end: toISO(end) };
}

function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function ClientEntries() {
  const { id } = useParams<{ id: string }>();
  const [client, setClient] = useState<Profile | null>(null);
  const [entries, setEntries] = useState<EntryWithDetails[]>([]);
  const [notes, setNotes] = useState<DayNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<Tab>('diary');
  const [period, setPeriod] = useState<Period>('this_month');

  useEffect(() => {
    if (!id) return;

    const load = async () => {
      const [{ data: profile }, { data: entryRows }, { data: noteRows }] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', id).maybeSingle(),
        supabase
          .from('diary_entries')
          .select('*, diary:diaries(*), answers:entry_answers(*, question:diary_questions(*))')
          .eq('user_id', id)
          .order('date', { ascending: false }),
        supabase
          .from('day_notes')
          .select('*')
          .eq('user_id', id)
          .order('noted_at', { ascending: false }),
      ]);

      setClient(profile ?? null);
      setEntries((entryRows as EntryWithDetails[]) ?? []);
      setNotes((noteRows as DayNote[]) ?? []);
      setLoading(false);
    };

    load();
  }, [id]);

  const toggle = (entryId: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(entryId) ? next.delete(entryId) : next.add(entryId);
      return next;
    });
  };

  const { start: periodStart, end: periodEnd } = periodRange(period);
  const inPeriod = (date: string) => (!periodStart || date >= periodStart) && (!periodEnd || date <= periodEnd);

  const filteredEntries = useMemo(
    () => entries.filter((e) => inPeriod(e.date)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, period]
  );
  const filteredNotes = useMemo(
    () => notes.filter((n) => inPeriod(toLocalISODate(n.noted_at))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, period]
  );

  // Pontos do gráfico: só perguntas tipo "scale", uma série por pergunta,
  // na ordem em que elas aparecem nos diários (mesmo padrão do gráfico
  // equivalente no lado da cliente, em ClientHome.tsx).
  const { evolutionData, evolutionQuestions } = useMemo(() => {
    const questionOrder: string[] = [];
    const byDate = new Map<string, EvolutionPoint>();
    const sorted = [...filteredEntries].sort((a, b) => a.date.localeCompare(b.date));
    for (const entry of sorted) {
      for (const answer of entry.answers) {
        if (answer.question.type !== 'scale' || answer.answer_value === null) continue;
        const q = answer.question.text;
        if (!questionOrder.includes(q)) questionOrder.push(q);
        const point = byDate.get(entry.date) ?? { date: entry.date };
        point[q] = answer.answer_value;
        byDate.set(entry.date, point);
      }
    }
    return { evolutionData: [...byDate.values()], evolutionQuestions: questionOrder };
  }, [filteredEntries]);

  const handleExportCsv = () => {
    const rows: string[][] = [['Data', 'Diário', 'Pergunta', 'Resposta']];
    const sorted = [...filteredEntries].sort((a, b) => b.date.localeCompare(a.date));
    for (const entry of sorted) {
      const sortedAnswers = [...entry.answers].sort((a, b) => a.question.order_num - b.question.order_num);
      for (const answer of sortedAnswers) {
        const value = answer.question.type === 'emotion'
          ? (answer.answer_text ?? '').split('|').map((s) => s.trim()).filter(Boolean).join('; ')
          : (answer.answer_text ?? answer.answer_value?.toString() ?? '');
        rows.push([formatDateLong(entry.date), entry.diary?.name ?? '', answer.question.text, value]);
      }
    }
    const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\n');
    const label = PERIOD_OPTIONS.find((p) => p.value === period)?.label ?? period;
    downloadCsv(`diario-${client?.name ?? 'cliente'}-${label}.csv`, csv);
  };

  // Agrupa as anotações filtradas por data local.
  const notesByDate = useMemo(() => {
    return filteredNotes.reduce<Record<string, DayNote[]>>((acc, note) => {
      const date = toLocalISODate(note.noted_at);
      if (!acc[date]) acc[date] = [];
      acc[date].push(note);
      return acc;
    }, {});
  }, [filteredNotes]);
  const noteDates = Object.keys(notesByDate).sort((a, b) => b.localeCompare(a));

  if (loading) return <PageSpinner />;

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="mb-6">
        <Link to={`/clients/${id}`} className="flex items-center gap-2 text-sm text-dark/50 hover:text-petrol-700 transition-colors mb-4">
          <ArrowLeft size={16} />
          Voltar para {client?.name || 'Cliente'}
        </Link>
        <h1 className="text-2xl font-semibold text-dark font-serif">{client?.name || 'Cliente'}</h1>
        <p className="text-dark/50 text-sm mt-1">
          {filteredEntries.length} registro{filteredEntries.length !== 1 ? 's' : ''} de diário
          {' · '}
          {filteredNotes.length} anotaç{filteredNotes.length !== 1 ? 'ões' : 'ão'}
          {' · '}
          no período selecionado
        </p>
      </div>

      {/* Período */}
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div className="flex gap-1.5 flex-wrap">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setPeriod(opt.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                period === opt.value
                  ? 'bg-petrol-700 text-white border-petrol-700'
                  : 'bg-white text-dark/60 border-beige-300 hover:border-petrol-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <Button variant="secondary" onClick={handleExportCsv} disabled={filteredEntries.length === 0}>
          <Download size={16} />
          Exportar CSV
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-beige-100 rounded-xl p-1 mb-5">
        <button
          onClick={() => setActiveTab('diary')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-all ${
            activeTab === 'diary' ? 'bg-white text-dark shadow-sm' : 'text-dark/50 hover:text-dark/70'
          }`}
        >
          <BookOpen size={15} />
          Registros do Diário
          {filteredEntries.length > 0 && (
            <span className="bg-petrol-100 text-petrol-700 text-xs rounded-full px-1.5 py-0.5">{filteredEntries.length}</span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('notes')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-all ${
            activeTab === 'notes' ? 'bg-white text-dark shadow-sm' : 'text-dark/50 hover:text-dark/70'
          }`}
        >
          <PenLine size={15} />
          Anotações
          {filteredNotes.length > 0 && (
            <span className="bg-amber-100 text-amber-700 text-xs rounded-full px-1.5 py-0.5">{filteredNotes.length}</span>
          )}
        </button>
      </div>

      {/* ── Aba Diário ── */}
      {activeTab === 'diary' && (
        filteredEntries.length === 0 ? (
          <EmptyState title="Nenhum registro no período" description="O cliente não respondeu o diário nesse intervalo" />
        ) : (
          <div className="space-y-3">
            {evolutionQuestions.length > 0 && (
              <Card>
                <CardBody>
                  <h3 className="text-sm font-semibold text-dark font-serif mb-1">Evolução no período</h3>
                  <EvolutionChart data={evolutionData} questions={evolutionQuestions} />
                </CardBody>
              </Card>
            )}
            {filteredEntries.map((entry) => {
              const isOpen = expanded.has(entry.id);
              const sortedAnswers = [...entry.answers].sort((a, b) => a.question.order_num - b.question.order_num);

              return (
                <Card key={entry.id}>
                  <button
                    className="w-full flex items-center justify-between px-6 py-4 hover:bg-beige-50 transition-colors text-left"
                    onClick={() => toggle(entry.id)}
                  >
                    <div>
                      <div className="font-medium text-dark text-sm capitalize">{formatDateLong(entry.date)}</div>
                      <div className="text-xs text-dark/40 mt-0.5">
                        {entry.diary?.name} · {sortedAnswers.length} resposta{sortedAnswers.length !== 1 ? 's' : ''}
                      </div>
                    </div>
                    {isOpen ? <ChevronUp size={16} className="text-dark/30" /> : <ChevronDown size={16} className="text-dark/30" />}
                  </button>

                  {isOpen && (
                    <div className="px-6 pb-4 border-t border-beige-200 space-y-4 pt-4">
                      {sortedAnswers.map((answer) => (
                        <div key={answer.id}>
                          <div className="text-xs font-medium text-dark/50 mb-1">{answer.question.text}</div>
                          {answer.question.type === 'scale' && answer.answer_value !== null ? (
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-full bg-petrol-700 text-white text-sm flex items-center justify-center font-semibold">
                                {answer.answer_value}
                              </div>
                              <div className="flex-1 h-2 bg-beige-200 rounded-full overflow-hidden">
                                <div className="h-full bg-petrol-600 rounded-full" style={{ width: `${(answer.answer_value / 10) * 100}%` }} />
                              </div>
                              <span className="text-xs text-dark/30">10</span>
                            </div>
                          ) : answer.question.type === 'emotion' && answer.answer_text ? (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {answer.answer_text.split('|').map(s => s.trim()).filter(Boolean).map(v => (
                                <span key={v} className="inline-flex items-center gap-1 bg-petrol-50 text-petrol-700 text-xs font-medium px-2 py-1 rounded-full">{v}</span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm text-dark bg-beige-50 rounded-lg px-3 py-2">
                              {answer.answer_text || answer.answer_value?.toString() || '—'}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )
      )}

      {/* ── Aba Anotações ── */}
      {activeTab === 'notes' && (
        filteredNotes.length === 0 ? (
          <EmptyState title="Nenhuma anotação no período" description="O cliente não fez anotações nesse intervalo" />
        ) : (
          <div className="space-y-6">
            {noteDates.map(date => (
              <div key={date}>
                <h3 className="text-xs font-semibold text-dark/40 uppercase tracking-wide mb-2 capitalize">
                  {formatDateLong(date)}
                </h3>
                <div className="space-y-2">
                  {notesByDate[date].map(note => {
                    const emotions = (note.emotions || []) as NoteEmotion[];
                    return (
                      <Card key={note.id} className="border-beige-200">
                        <CardBody className="py-3">
                          <div className="flex items-center gap-2 mb-2">
                            <Clock size={12} className="text-dark/30" />
                            <span className="text-xs text-dark/40">{formatTime(note.noted_at)}</span>
                          </div>
                          {note.content && (
                            <p className="text-sm text-dark mb-2 whitespace-pre-wrap">{note.content}</p>
                          )}
                          {emotions.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {emotions.map((em, i) => (
                                <span key={i} className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 text-xs font-medium px-2 py-1 rounded-full">
                                  {EMOTION_EMOJIS[em.label] || ''} {em.label}
                                  <span className="ml-0.5 bg-amber-100 text-amber-600 rounded-full px-1.5 py-0.5 text-[10px] font-semibold">
                                    {em.intensity}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                        </CardBody>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}
