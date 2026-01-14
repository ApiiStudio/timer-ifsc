import React, { useEffect, useMemo, useRef, useState } from "react";

const format = (s) => {
  const sign = s < 0 ? "-" : "";
  const abs = Math.abs(Math.floor(s));
  const m = Math.floor(abs / 60).toString().padStart(2, "0");
  const sec = (abs % 60).toString().padStart(2, "0");
  return `${sign}${m}:${sec}`;
};

function useBeeper() {
  const ctxRef = useRef(null);
  const ensureCtx = () => {
    if (!ctxRef.current) ctxRef.current = new (window.AudioContext || window.webkitAudioContext)();
    return ctxRef.current;
  };

  const tone = async (freq = 880, dur = 0.12, type = "sine", gain = 0.08) => {
    const ctx = ensureCtx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = gain;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    await new Promise((r) => setTimeout(r, dur * 1000));
    o.stop();
  };

  const startBeep = async () => {
    await tone(880, 0.20, "square");
    await new Promise((r) => setTimeout(r, 100));
    await tone(1320, 0.20, "square");
  };

  const warnBeep = async () => tone(660, 0.5, "square");
  const tick = async () => tone(880, 0.09, "sine");
  const endBuzzer = async () => {
    const ctx = ensureCtx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sawtooth";
    o.frequency.value = 220;
    g.gain.value = 0.05;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    await new Promise((r) => setTimeout(r, 1000));
    o.stop();
  };

  return { startBeep, warnBeep, tick, endBuzzer };
}

const IFSC_PRESETS = {
  boulder: {
    clasificatoria: {
      climb: 5 * 60,
      transition: 15,
    },
    final: {
      observationPerBoulder: 60 * 2, // 1 min por bloque
      transition: 15,
      numBoulders: 4,
      numCompetitors: 6,
      climb: 4 * 60,
    }
  },
  promo: {
    climb: 2 * 60 * 60,
  },
};

// Sequence for final: for each boulder -> transition + visualization; then a pause; then for each boulder and competitor -> transition + climb
const FINAL_PHASES = (() => {
  const phases = [];
  const cfg = IFSC_PRESETS.boulder.final;
  for (let b = 1; b <= cfg.numBoulders; b++) {
    phases.push({ type: "transition", duration: cfg.transition, boulder: b, label: `Transición antes Visualización Bloque ${b}` });
    phases.push({ type: "visualization", duration: cfg.observationPerBoulder, boulder: b, label: `Visualización Bloque ${b}` });
  }
  // pause before climbs - requires manual start
  phases.push({ type: "pause", duration: 0, label: "Pausa antes de Escaladas" });

  for (let b = 1; b <= cfg.numBoulders; b++) {
    for (let c = 1; c <= cfg.numCompetitors; c++) {
      phases.push({ type: "transition", duration: cfg.transition, boulder: b, competitor: c, label: `Transición antes Escalada Bloque ${b} Competidor ${c}` });
      phases.push({ type: "climb", duration: cfg.climb, boulder: b, competitor: c, label: `Escalada Bloque ${b} Competidor ${c}` });
    }
  }
  return phases;
})();

export default function CompetitionTimer() {
  const [discipline, setDiscipline] = useState("boulder");
  const [round, setRound] = useState("clasificatoria");

  const [phase, setPhase] = useState("idle");
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(false);

  // Para finales
  const [currentBoulder, setCurrentBoulder] = useState(1);
  const [currentCompetitor, setCurrentCompetitor] = useState(1);
  const [finalPhaseIdx, setFinalPhaseIdx] = useState(0);

  const beeper = useBeeper();
  const lastSecondRef = useRef(null);

  const palette = useMemo(() => {
    if (!running && phase === "idle") return "bg-emerald-700";
    if (seconds <= 10) return "bg-red-700";
    if (seconds <= 30) return "bg-orange-600";
    if (seconds <= 60) return "bg-amber-500";
    return "bg-emerald-700";
  }, [seconds, running, phase]);

  const resetForDiscipline = () => {
    setRunning(false);
    if (discipline === "boulder") {
      if (round === "clasificatoria") {
        setPhase("transition");
        setSeconds(IFSC_PRESETS.boulder.clasificatoria.transition);
      } else if (round === "final") {
  // start the final sequence at the first FINAL_PHASES entry (which is a transition before visualization)
  setFinalPhaseIdx(0);
  const p = FINAL_PHASES[0];
  setPhase(p.type);
  setSeconds(p.duration);
  setCurrentBoulder(p.boulder || 1);
  setCurrentCompetitor(p.competitor || 1);
  // only auto-run when the phase is not the pause phase
  setRunning(p.type !== "pause");
      }
    } else if (discipline === "promo") {
      setPhase("climb");
      setSeconds(IFSC_PRESETS.promo.climb);
    }
  };

  useEffect(() => {
    resetForDiscipline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discipline, round]);

  useEffect(() => {
  if (!running) return;
  const id = setInterval(() => setSeconds((s) => s - 1), 1000);
  return () => clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (seconds < 0) return;
    if (seconds !== lastSecondRef.current) {
      lastSecondRef.current = seconds;
      if (seconds === 60) beeper.warnBeep();
      if (seconds <= 10 && seconds > 0) beeper.tick();
      if (seconds === 0) {
        beeper.endBuzzer().then(() => {
          // don't auto-advance if we're in the special pause phase (we want manual start)
          if (discipline === "boulder" && round === "final" && phase === "pause") return;
          advancePhase();
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds]);

  const advancePhase = () => {
    // stop the clock while we set next phase
    setRunning(false);

    if (discipline === "boulder") {
      if (round === "clasificatoria") {
        if (phase === "transition") {
          setPhase("climb");
          setSeconds(IFSC_PRESETS.boulder.clasificatoria.climb);
        } else if (phase === "climb") {
          setPhase("transition");
          setSeconds(IFSC_PRESETS.boulder.clasificatoria.transition);
        }
        setRunning(true);
      } else if (round === "final") {
        // if we're already at the last phase, finish
        const nextIdx = finalPhaseIdx + 1;
        if (nextIdx >= FINAL_PHASES.length) {
          setPhase("finished");
          setSeconds(0);
          setRunning(false);
          return;
        }

        // move to next entry in FINAL_PHASES
        setFinalPhaseIdx(nextIdx);
        const next = FINAL_PHASES[nextIdx];
        setPhase(next.type);
        setSeconds(next.duration);
        setCurrentBoulder(next.boulder || currentBoulder);
        setCurrentCompetitor(next.competitor || currentCompetitor);

        // auto-run transition, visualization and climb; only 'pause' stays stopped
        if (next.type === "transition" || next.type === "visualization" || next.type === "climb") {
          setRunning(true);
        } else {
          setRunning(false);
        }
      }
    } else if (discipline === "promo") {
      setPhase("finished");
      setSeconds(0);
    }
  };

  const startPause = () => {
    // if we're in final pause phase and user starts, we should advance to the next phase (first transition before climbs)
    if (!running && round === "final" && discipline === "boulder" && phase === "pause") {
      // advance to next phase (which should be the transition before first climb)
      const nextIdx = Math.min(FINAL_PHASES.length - 1, finalPhaseIdx + 1);
      setFinalPhaseIdx(nextIdx);
      const next = FINAL_PHASES[nextIdx];
      setPhase(next.type);
      setSeconds(next.duration);
      setCurrentBoulder(next.boulder || currentBoulder);
      setCurrentCompetitor(next.competitor || currentCompetitor);
      // if the next is transition, auto-run
  const willRun = next.type === "transition" || next.type === "visualization" || next.type === "climb";
      setRunning(willRun);
      if (!willRun && seconds > 0) beeper.startBeep();
      return;
    }

    if (!running && seconds > 0) beeper.startBeep();
    setRunning((r) => !r);
  };

  const resetPhase = () => {
    resetForDiscipline();
  };

  const addTime = (delta) => setSeconds((s) => Math.max(0, s + delta));

  const nextPhase = () => {
    advancePhase();
  };

  const enterFullscreen = async () => {
    const el = document.documentElement;
    if (!document.fullscreenElement) await el.requestFullscreen();
    else await document.exitFullscreen();
  };

  // Teclas rápidas
  useEffect(() => {
    const handleKey = (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        startPause();
      } else if (e.key.toLowerCase() === "f") {
        enterFullscreen();
      } else if (e.key.toLowerCase() === "r") {
        resetPhase();
      } else if (e.key === "+") {
        addTime(10);
      } else if (e.key === "-") {
        addTime(-10);
      } else if (e.key.toLowerCase() === "n") {
        nextPhase();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  });

  const headerLabel = useMemo(() => {
    if (discipline === "boulder") {
      if (round === "clasificatoria") {
        return phase === "climb" ? "Escalada Clasif." : "Transición";
      } else if (round === "final") {
  const p = FINAL_PHASES[finalPhaseIdx] || {};
  if (p.label) return p.label;
  if (phase === "visualization") return `Visualización Bloque ${currentBoulder}`;
  if (phase === "climb") return `Escalada Final Bloque ${currentBoulder} – Competidor ${currentCompetitor}`;
  if (phase === "transition") return `Transición`;
  if (phase === "pause") return `Pausa antes de Escaladas`;
  if (phase === "finished") return `Finalizado`;
      }
    } else if (discipline === "promo") {
      if (phase === "climb") return `Promo – Escalada Libre (2h)`;
      if (phase === "finished") return `Promo Finalizada`;
    }
    return "Listo";
  }, [discipline, round, phase, currentBoulder, currentCompetitor, finalPhaseIdx]);

  // timer size class: promo uses a smaller responsive size so 120:00 fits on screen
  const timerClass = useMemo(() => {
    if (discipline === "promo") return "font-mono tracking-tight text-[30vw] md:text-30rem] select-none flex items-center justify-center";
    return "font-mono tracking-tight text-[30vw] md:text-[30rem] select-none flex items-center justify-center h-[1em]";
  }, [discipline]);

  return (
    <div className={`min-h-screen text-white ${palette} transition-colors duration-300`}>
      <div className="max-w-6xl mx-auto p-4 md:p-8">
        <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              className="px-3 py-2 rounded-2xl bg-black/30 border border-white/20"
            >
              <option value="boulder">Boulder IFSC</option>
              <option value="promo">Promo</option>
            </select>

            {discipline === "boulder" && (
              <select
                value={round}
                onChange={(e) => setRound(e.target.value)}
                className="px-3 py-2 rounded-2xl bg-black/30 border border-white/20"
              >
                <option value="clasificatoria">Clasificatoria</option>
                <option value="final">Final</option>
                
              </select>
            )}
            

            <button onClick={enterFullscreen} className="px-3 py-2 rounded-2xl bg-black/30 border border-white/20">Fullscreen (F)</button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={startPause} className="px-4 py-2 rounded-2xl bg-white text-black font-semibold">{running ? "Pausar (Space)" : "Iniciar (Space)"}</button>
            <button onClick={resetPhase} className="px-4 py-2 rounded-2xl bg-black/30 border border-white/20">Reiniciar (R)</button>
            <button onClick={() => addTime(10)} className="px-4 py-2 rounded-2xl bg-black/30 border border-white/20">+10s (+)</button>
            <button onClick={() => addTime(-10)} className="px-4 py-2 rounded-2xl bg-black/30 border border-white/20">-10s (-)</button>
            <button onClick={nextPhase} className="px-4 py-2 rounded-2xl bg-black/30 border border-white/20">Siguiente (N)</button>
          </div>
        </div>

        <div className="p-20 text-center  flex flex-col items-center justify-center">
          <h1 className="text-xl md:text-2xl opacity-80 mb-3">{headerLabel}</h1>
          <div className={timerClass}>
            {format(seconds)}
          </div>
        </div>
      </div>
    </div>
  );
}
