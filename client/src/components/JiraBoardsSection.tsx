import { useEffect, useState } from "react";
import { Check, CheckCircle2, LayoutGrid, Plus, Search, X } from "lucide-react";
import type { AppSettings, JiraBoardSearchResult } from "../types";
import { api } from "../lib/api";
import { cn } from "../lib/utils";
import { hintClass, inputClass, secondaryButton, Section } from "./settings-ui";

type JiraBoards = AppSettings["jira"];

interface JiraBoardsSectionProps {
  boards: JiraBoards;
  /** Hay credenciales guardadas: se pueden buscar tableros en Jira. */
  connected: boolean;
  /** Guarda al instante la lista o el tablero activo. */
  onSave: (next: Partial<JiraBoards>) => Promise<void>;
}

/** Sprint, Métricas y Mi día necesitan sprints: un tablero kanban no tiene. */
function isKanban(board: JiraBoardSearchResult) {
  return board.type === "kanban";
}

function boardTypeLabel(board: JiraBoardSearchResult) {
  if (isKanban(board)) return "Kanban · sin sprints";
  if (board.type === "scrum") return "Scrum";
  if (board.type === "simple") return "Gestionado por el equipo";
  return board.type;
}

export function JiraBoardsSection({ boards, connected, onSave }: JiraBoardsSectionProps) {
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(boards.boards.length === 0);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<JiraBoardSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Búsqueda con espera corta para no consultar Jira en cada tecla.
  useEffect(() => {
    if (!connected || !adding) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await api.searchJiraBoards(query.trim());
        if (active) setResults(res.boards);
      } catch (err) {
        if (active) {
          setResults(null);
          setSearchError(err instanceof Error ? err.message : "No se pudieron buscar tableros");
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [connected, adding, query]);

  const run = async (next: Partial<JiraBoards>) => {
    setBusy(true);
    try {
      await onSave(next);
    } finally {
      setBusy(false);
    }
  };

  const savedIds = new Set(boards.boards.map((board) => board.id));

  const addBoard = async (board: JiraBoardSearchResult) => {
    await run({
      boards: [
        ...boards.boards,
        { id: board.id, name: board.name, projectKey: board.projectKey, columnStages: {} }
      ]
    });
    setQuery("");
    setAdding(false);
  };

  const removeBoard = async (id: string) => {
    const board = boards.boards.find((item) => item.id === id);
    if (!board) return;
    const hasStages = Object.keys(board.columnStages || {}).length > 0;
    if (hasStages && !confirm(`¿Quitar «${board.name || board.id}»? Se pierden sus ajustes de columnas.`)) return;
    const remaining = boards.boards.filter((item) => item.id !== id);
    await run({ boards: remaining });
    if (!remaining.length) setAdding(true);
  };

  return (
    <Section
      id="settings-boards"
      icon={<LayoutGrid className="h-4 w-4" />}
      title="Tableros"
      description="Los tableros de Jira con los que trabajas. Sprint, Métricas y Mi día muestran el activo; cámbialo aquí o desde la barra lateral."
      actions={
        connected &&
        boards.boards.length > 0 &&
        !adding && (
          <button type="button" onClick={() => setAdding(true)} className={secondaryButton}>
            <Plus className="h-3.5 w-3.5" />
            Agregar tablero
          </button>
        )
      }
    >
      {!connected ? (
        <p className={hintClass}>Guarda primero la conexión con Jira para buscar tus tableros.</p>
      ) : (
        <div className="grid gap-4">
          {boards.boards.length > 0 && (
            <ul className="overflow-hidden rounded-xl border border-[var(--line)]">
              {boards.boards.map((board) => {
                const active = board.id === boards.activeBoardId;
                return (
                  <li
                    key={board.id}
                    className="flex items-center gap-3 border-t border-[var(--line)] px-3.5 py-2.5 first:border-t-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-[var(--text)]">
                        {board.name || `Tablero ${board.id}`}
                      </div>
                      <div className="text-[11.5px] text-[var(--muted)]">
                        {board.projectKey ? `${board.projectKey} · ` : ""}ID {board.id}
                      </div>
                    </div>
                    {active ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Activo
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run({ activeBoardId: board.id })}
                        className={secondaryButton}
                      >
                        Usar este
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeBoard(board.id)}
                      title={`Quitar ${board.name || board.id}`}
                      aria-label={`Quitar ${board.name || board.id}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {adding && (
            <div className="grid gap-2.5">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    autoFocus={boards.boards.length > 0}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Busca por nombre del tablero, clave del proyecto o ID"
                    aria-label="Buscar tablero"
                    className={cn(inputClass, "pl-8")}
                  />
                </div>
                {boards.boards.length > 0 && (
                  <button type="button" onClick={() => setAdding(false)} className={secondaryButton}>
                    Cancelar
                  </button>
                )}
              </div>

              {searchError ? (
                <p className="text-xs text-red-500">{searchError}</p>
              ) : !results || (searching && !results.length) ? (
                <div className="h-24 animate-pulse rounded-xl bg-[var(--panel-soft)]" />
              ) : results.length === 0 ? (
                <p className={hintClass}>
                  No encontramos tableros{query.trim() ? ` para «${query.trim()}»` : ""}. Prueba con otra parte del
                  nombre, la clave del proyecto (p. ej. CORE) o el ID que aparece en la URL del tablero (…/boards/123).
                </p>
              ) : (
                <ul
                  className={cn(
                    "max-h-72 overflow-y-auto rounded-xl border border-[var(--line)] transition-opacity",
                    searching && "opacity-60"
                  )}
                >
                  {results.map((board) => {
                    const saved = savedIds.has(board.id);
                    const kanban = isKanban(board);
                    return (
                      <li
                        key={board.id}
                        className="flex items-center gap-3 border-t border-[var(--line)] px-3.5 py-2 first:border-t-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium text-[var(--text)]">{board.name}</div>
                          <div className="truncate text-[11.5px] text-[var(--muted)]">
                            {[board.projectName || board.projectKey, boardTypeLabel(board), `ID ${board.id}`]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                        {saved ? (
                          <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5" />
                            Agregado
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || kanban}
                            title={kanban ? "La app trabaja con sprints; los tableros kanban no tienen" : undefined}
                            onClick={() => addBoard(board)}
                            className={secondaryButton}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Agregar
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {results && results.length >= 50 && !query.trim() && (
                <p className={hintClass}>Mostrando los primeros 50. Escribe para encontrar el tuyo.</p>
              )}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
