import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { type GameMode, MODES } from './engine';
import { GradeBadge } from './GradeBadge';
import type { GradeAssessment } from './grades';
import { RankingResult } from './RankingResult';
import {
  type DeviceSession,
  type Rank,
  type Ranking,
  RankingError,
  rankingApi,
  readPending,
  syncRuns,
} from './rankingClient';
import { ScoreRules } from './ScoreRules';

export function RankingView({
  session,
  onBack,
  onGame,
}: {
  session: DeviceSession | null;
  onBack: () => void;
  onGame: () => void;
}) {
  const [selected, setSelected] = useState<Rank | null>(null);
  const [mode, setMode] = useState<GameMode>('fast');
  const [offset, setOffset] = useState(0);
  const [version, setVersion] = useState('all');
  const [metric, setMetric] = useState<'master' | 'business'>('master');
  const [ownParticipants, setOwnParticipants] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [stats, setStats] = useState<
    {
      mode: GameMode;
      best: number;
      business_best: number;
      attempts: number;
      passed: number;
      assessment: GradeAssessment;
      bestRulesVersion?: string;
      bestBusinessRulesVersion?: string;
    }[]
  >([]);
  const requestId = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const [r, profile] = await Promise.all([
        rankingApi<Ranking>(
          `/rankings?mode=${mode}&metric=${metric}&offset=${offset}${version === 'auto' ? '' : `&rulesVersion=${encodeURIComponent(version)}`}`,
          null
        ),
        session
          ? rankingApi<{ stats: typeof stats; participantIds: string[] }>('/me', session).catch((error) => {
              if (error instanceof RankingError && error.status === 401) return { stats: [], participantIds: [] };
              throw error;
            })
          : Promise.resolve({ stats: [], participantIds: [] }),
      ]);
      if (current !== requestId.current) return;
      setRanking(r);
      setStats(profile.stats);
      setOwnParticipants(profile.participantIds);
    } catch (cause) {
      if (current === requestId.current) setError((cause as Error).message);
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [mode, metric, offset, session, version]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 30000);
    return () => {
      requestId.current++;
      clearInterval(timer);
    };
  }, [refresh]);
  return (
    <main className="training-home training-ranking-screen">
      <div className="training-container">
        <button type="button" className="training-back" onClick={onBack}>
          メニュー
        </button>
        <header className="training-title">
          <h1>みんなのランキング</h1>
        </header>
        <div className="ranking-account">
          <span>ランキングの表示名は自動で付きます。</span>
          <ScoreRules />
        </div>
        <div className="training-history-filters" role="group" aria-label="ランキングの種類">
          {(['master', 'business'] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={metric === key}
              onClick={() => {
                setMetric(key);
                setOffset(0);
                setRanking(null);
              }}
            >
              {key === 'master' ? 'マスター評価 / 100' : '営業スコア'}
            </button>
          ))}
        </div>

        <div className="ranking-stats">
          {(Object.keys(MODES) as GameMode[]).map((key) => {
            const s = stats.find((v) => v.mode === key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                onClick={() => {
                  setMode(key);
                  setVersion('all');
                  setOffset(0);
                  setRanking(null);
                }}
              >
                <span>{MODES[key].label}</span>
                <strong>
                  {metric === 'master' ? (s?.best ?? '—') : (s?.business_best?.toLocaleString() ?? '—')}
                  <small>{metric === 'master' ? '点' : 'pt'}</small>
                </strong>
                <small>自己最高 · {s?.attempts ?? 0}回</small>
              </button>
            );
          })}
        </div>
        <div className="ranking-version-picker">
          <label>
            ランキングの採点条件
            <select
              aria-label="ランキングの採点条件"
              value={version}
              onChange={(event) => {
                setVersion(event.target.value);
                setOffset(0);
              }}
            >
              <option value="all">すべての記録（条件別の順位）</option>
              {(ranking?.availableVersions ?? []).map((entry) => (
                <option key={entry.rulesVersion} value={entry.rulesVersion}>
                  {entry.rulesVersion === ranking?.currentRulesVersion
                    ? '現在の条件'
                    : `以前の条件（${entry.rulesVersion.split('-').at(-1)}）`}{' '}
                  · {entry.players}人 / {entry.attempts}回
                </option>
              ))}
            </select>
          </label>
          <p>行を押すとリザルト。採点条件ごとに順位を分けています。</p>
        </div>
        <section className="ranking-board training-panel">
          <div className="ranking-board-heading">
            <h2>
              {MODES[mode].label}{' '}
              <small>
                {version === 'all'
                  ? 'すべての記録'
                  : ranking?.rulesVersion === ranking?.currentRulesVersion
                    ? '現在の条件'
                    : '以前の条件'}
              </small>
            </h2>
            <span>
              {ranking?.totalPlayers ?? 0}
              {version === 'all' ? '件（条件ごとに自己ベスト）' : '人'}
            </span>
            <button type="button" disabled={loading} onClick={() => void refresh()}>
              {loading ? '更新中…' : '更新'}
            </button>
          </div>
          <div className="ranking-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>順位</th>
                  <th>プレイヤー</th>
                  <th>マスター</th>
                  <th>営業</th>
                  <th>{mode === 'full' ? '完了見込' : '完了'}</th>
                  <th>挑戦</th>
                </tr>
              </thead>
              <tbody>
                {ranking?.players.map((row, index) => (
                  <Fragment key={`${row.rulesVersion ?? ranking.rulesVersion}-${row.player_id}`}>
                    {version === 'all' &&
                      (index === 0 || ranking.players[index - 1].rulesVersion !== row.rulesVersion) && (
                        <tr className="ranking-condition-row">
                          <td colSpan={6}>
                            {row.rulesVersion === ranking.currentRulesVersion
                              ? '現在の採点条件'
                              : `以前の採点条件（${row.rulesVersion?.split('-').at(-1)}）`}
                          </td>
                        </tr>
                      )}
                    <tr
                      className="ranking-result-row"
                      data-self={ownParticipants.includes(row.player_id)}
                      onClick={() => setSelected(row)}
                    >
                      <td>{row.rank}</td>
                      <td>
                        <button
                          type="button"
                          className="ranking-name-button"
                          aria-label={`${row.display_name}のリザルトを見る`}
                          onClick={() => setSelected(row)}
                        >
                          {row.display_name}
                          {ownParticipants.includes(row.player_id) ? '（あなた）' : ''}
                        </button>
                      </td>
                      <td>
                        <b>{row.score}</b>
                        <GradeBadge score={row.score} assessment={row.assessment} />
                      </td>
                      <td>
                        <b>
                          {row.business_score.toLocaleString()}
                          <small>pt</small>
                        </b>
                        <small>売上 ¥{row.revenue.toLocaleString()}</small>
                      </td>
                      <td>
                        {row.done}/{row.total}杯
                      </td>
                      <td>{row.attempts}回</td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
            {!loading && ranking?.players.length === 0 && (
              <p>この条件の記録はまだありません。「すべての記録」で過去の挑戦も確認できます。</p>
            )}
          </div>
          {(ranking?.totalPlayers ?? 0) > 100 && (
            <div className="ranking-pagination">
              <button
                type="button"
                disabled={offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, offset - 100))}
              >
                前へ
              </button>
              <span>
                {offset + 1}〜{Math.min(offset + 100, ranking?.totalPlayers ?? 0)}
                {version === 'all' ? '件目' : '位'}
              </span>
              <button
                type="button"
                disabled={offset + 100 >= (ranking?.totalPlayers ?? 0) || loading}
                onClick={() => setOffset(offset + 100)}
              >
                次へ
              </button>
            </div>
          )}
        </section>
        {session && readPending().some((p) => p.playerId === session?.player.id) && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const { skipped } = await syncRuns(session);
                await refresh();
                if (skipped) setError('期限切れなどで共有できない記録があります。端末の履歴は残っています。');
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            未送信の記録を送る
          </button>
        )}

        {error && (
          <p role="alert" className="training-error">
            {error}
          </p>
        )}
        {selected && <RankingResult row={selected} mode={mode} onClose={() => setSelected(null)} />}
        <footer className="training-actionbar">
          <p>プレイヤーごとの自己ベスト。30秒ごとに更新。</p>
          <button type="button" className="training-primary" onClick={onGame}>
            ゲームに挑戦
          </button>
        </footer>
      </div>
    </main>
  );
}
