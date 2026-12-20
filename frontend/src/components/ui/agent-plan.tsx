"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  CircleDotDashed,
  CircleX,
} from "lucide-react";
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from "motion/react";

export type PlanStatus =
  | "completed"
  | "in-progress"
  | "pending"
  | "need-help"
  | "failed"
  | string;

export interface PlanSubtask {
  id: string;
  title: string;
  description: string;
  status: PlanStatus;
  priority?: string;
  tools?: string[];
  content?: React.ReactNode;
}

export interface PlanTask {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  status: PlanStatus;
  statusLabel?: string;
  priority?: string;
  dependencies?: string[];
  subtasks: PlanSubtask[];
  footer?: React.ReactNode;
}

function StatusIcon({
  status,
  small = false,
}: {
  status: PlanStatus;
  small?: boolean;
}) {
  const sizeClass = small ? "h-3.5 w-3.5" : "h-4.5 w-4.5";
  if (status === "completed") {
    return <CheckCircle2 className={`${sizeClass} text-emerald-500`} />;
  }
  if (status === "in-progress") {
    return <CircleDotDashed className={`${sizeClass} text-sky-500`} />;
  }
  if (status === "need-help") {
    return <CircleAlert className={`${sizeClass} text-amber-500`} />;
  }
  if (status === "failed") {
    return <CircleX className={`${sizeClass} text-rose-500`} />;
  }
  return <Circle className={`${sizeClass} text-muted-foreground`} />;
}

function badgeStyles(status: PlanStatus): string {
  if (status === "completed") {
    return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20";
  }
  if (status === "in-progress") {
    return "bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20";
  }
  if (status === "need-help") {
    return "bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20";
  }
  if (status === "failed") {
    return "bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20";
  }
  return "bg-muted text-muted-foreground border border-border";
}

export function AgentPlan({
  tasks,
  defaultExpanded = [],
  className = "",
}: {
  tasks: PlanTask[];
  defaultExpanded?: string[];
  className?: string;
}) {
  const [expandedTasks, setExpandedTasks] = useState<string[]>(defaultExpanded);
  const [expandedSubtasks, setExpandedSubtasks] = useState<Record<string, boolean>>({});
  const prefersReducedMotion = useReducedMotion() ?? false;

  const toggleTaskExpansion = (taskId: string) => {
    setExpandedTasks((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId],
    );
  };

  const toggleSubtaskExpansion = (taskId: string, subtaskId: string) => {
    const key = `${taskId}-${subtaskId}`;
    setExpandedSubtasks((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const taskVariants = {
    hidden: { opacity: 0, y: prefersReducedMotion ? 0 : -5 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        type: (prefersReducedMotion ? "tween" : "spring") as "tween" | "spring",
        stiffness: 500,
        damping: 30,
        duration: prefersReducedMotion ? 0.2 : undefined,
      },
    },
    exit: {
      opacity: 0,
      y: prefersReducedMotion ? 0 : -5,
      transition: { duration: 0.15 },
    },
  };

  const subtaskListVariants = {
    hidden: { opacity: 0, height: 0, overflow: "hidden" as const },
    visible: {
      height: "auto",
      opacity: 1,
      overflow: "visible" as const,
      transition: {
        duration: 0.25,
        staggerChildren: prefersReducedMotion ? 0 : 0.04,
        when: "beforeChildren" as const,
        ease: [0.2, 0.65, 0.3, 0.9] as const,
      },
    },
    exit: {
      height: 0,
      opacity: 0,
      overflow: "hidden" as const,
      transition: { duration: 0.2, ease: [0.2, 0.65, 0.3, 0.9] as const },
    },
  };

  const subtaskVariants = {
    hidden: { opacity: 0, x: prefersReducedMotion ? 0 : -10 },
    visible: {
      opacity: 1,
      x: 0,
      transition: {
        type: (prefersReducedMotion ? "tween" : "spring") as "tween" | "spring",
        stiffness: 500,
        damping: 25,
        duration: prefersReducedMotion ? 0.2 : undefined,
      },
    },
    exit: {
      opacity: 0,
      x: prefersReducedMotion ? 0 : -10,
      transition: { duration: 0.15 },
    },
  };

  const subtaskDetailsVariants = {
    hidden: { opacity: 0, height: 0, overflow: "hidden" as const },
    visible: {
      opacity: 1,
      height: "auto",
      overflow: "visible" as const,
      transition: { duration: 0.22, ease: [0.2, 0.65, 0.3, 0.9] as const },
    },
  };

  return (
    <motion.div
      className={`overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xs ${className}`}
      initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 8 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: { duration: 0.28, ease: [0.2, 0.65, 0.3, 0.9] },
      }}
    >
      <LayoutGroup>
        <div className="p-3 sm:p-4">
          <ul className="space-y-1.5">
            {tasks.map((task, index) => {
              const isExpanded = expandedTasks.includes(task.id);
              const label = task.statusLabel ?? task.status;

              return (
                <motion.li
                  key={task.id}
                  className={
                    index !== 0 ? "border-t border-border/60 pt-2" : ""
                  }
                  initial="hidden"
                  animate="visible"
                  variants={taskVariants}
                >
                  {/* Parent task row */}
                  <button
                    type="button"
                    onClick={() => toggleTaskExpansion(task.id)}
                    aria-expanded={isExpanded}
                    className="group flex w-full min-w-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/70"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="shrink-0">
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={task.status}
                            initial={{ opacity: 0, scale: 0.8, rotate: -10 }}
                            animate={{ opacity: 1, scale: 1, rotate: 0 }}
                            exit={{ opacity: 0, scale: 0.8, rotate: 10 }}
                            transition={{
                              duration: 0.18,
                              ease: [0.2, 0.65, 0.3, 0.9],
                            }}
                          >
                            <StatusIcon status={task.status} />
                          </motion.div>
                        </AnimatePresence>
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold tracking-tight text-foreground">
                          {task.title}
                        </div>
                        {task.subtitle && (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {task.subtitle}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 text-[11px]">
                      {task.dependencies && task.dependencies.length > 0 && (
                        <div className="hidden items-center gap-1 sm:flex">
                          {task.dependencies.map((dep, idx) => (
                            <span
                              key={idx}
                              className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-medium text-secondary-foreground"
                            >
                              {dep}
                            </span>
                          ))}
                        </div>
                      )}

                      <motion.span
                        key={task.status}
                        initial={{ scale: 1 }}
                        animate={{
                          scale: prefersReducedMotion ? 1 : [1, 1.06, 1],
                          transition: { duration: 0.3 },
                        }}
                        className={`rounded-full px-2 py-0.5 font-medium whitespace-nowrap ${badgeStyles(task.status)}`}
                      >
                        {label}
                      </motion.span>
                    </div>
                  </button>

                  {/* Subtasks tree with vertical dashed connecting line */}
                  <AnimatePresence initial={false}>
                    {isExpanded && (
                      <motion.div
                        className="relative overflow-hidden"
                        variants={subtaskListVariants}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        layout
                      >
                        <div className="absolute bottom-2 left-[19px] top-1 border-l-2 border-dashed border-muted-foreground/30" />
                        <ul className="mb-1.5 ml-3 mr-1 mt-1 space-y-0.5">
                          {task.subtasks.map((subtask) => {
                            const subtaskKey = `${task.id}-${subtask.id}`;
                            const isSubExpanded = Boolean(
                              expandedSubtasks[subtaskKey] ||
                                subtask.status === "failed",
                            );

                            return (
                              <motion.li
                                key={subtask.id}
                                className="flex flex-col py-0.5 pl-6"
                                variants={subtaskVariants}
                                layout
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleSubtaskExpansion(task.id, subtask.id)
                                  }
                                  className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/60"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <span className="shrink-0">
                                      <StatusIcon status={subtask.status} small />
                                    </span>
                                    <span className="truncate text-xs font-medium text-foreground">
                                      {subtask.title}
                                    </span>
                                  </span>
                                  {subtask.priority && (
                                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                                      {subtask.priority}
                                    </span>
                                  )}
                                </button>

                                <AnimatePresence initial={false}>
                                  {isSubExpanded && (
                                    <motion.div
                                      className="ml-1.5 mt-0.5 overflow-hidden border-l border-dashed border-foreground/20 pl-4 text-xs text-muted-foreground"
                                      variants={subtaskDetailsVariants}
                                      initial="hidden"
                                      animate="visible"
                                      exit="hidden"
                                      layout
                                    >
                                      <p className="break-words py-1 leading-relaxed">
                                        {subtask.description}
                                      </p>
                                      {subtask.content && (
                                        <div className="py-1">{subtask.content}</div>
                                      )}
                                      {subtask.tools && subtask.tools.length > 0 && (
                                        <div className="mb-1.5 mt-0.5 flex flex-wrap items-center gap-1">
                                          {subtask.tools.map((tool, idx) => (
                                            <span
                                              key={idx}
                                              className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-medium text-secondary-foreground"
                                            >
                                              {tool}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </motion.div>
                                  )}
                                </AnimatePresence>
                              </motion.li>
                            );
                          })}
                        </ul>

                        {task.footer && (
                          <div className="ml-9 mr-2 mb-2 mt-2 border-t border-border/70 pt-2.5">
                            {task.footer}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </ul>
        </div>
      </LayoutGroup>
    </motion.div>
  );
}

export default AgentPlan;
