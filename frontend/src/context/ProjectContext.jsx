import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  createProject,
  deleteProject,
  duplicateProject,
  extractErrorMessage,
  listProjects,
  openProject,
  restoreProject,
  setCurrentProjectId,
  updateProject,
} from "../api/client";
import { useAuth } from "./AuthContext";

export const ProjectContext = createContext(null);

/**
 * The founder's startup projects and which one is open. Every project-scoped
 * view reads `currentProject` from here. The server remembers the last-opened
 * project, so it reopens after login on any device.
 */
export function ProjectProvider({ children }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [currentId, setCurrentId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const readOnly = Boolean(user?.is_demo);

  // Every request carries the open project, so the Knowledge Hub is scoped to it.
  setCurrentProjectId(currentId);

  const refresh = useCallback(async () => {
    const rows = await listProjects();
    setProjects(rows);
    return rows;
  }, []);

  // Load on login; a brand-new founder gets a first project without being asked.
  useEffect(() => {
    if (!user) {
      setProjects([]);
      setCurrentId(null);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError("");
    (async () => {
      try {
        let rows = await listProjects();
        if (!rows.length && !user.is_demo) {
          rows = [await createProject({})];
        }
        if (!active) return;
        setProjects(rows);
        setCurrentId(rows[0]?.id ?? null); // server sorts most recently opened first
      } catch (err) {
        if (active) setError(extractErrorMessage(err, "Could not load your projects."));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectProject = useCallback((id) => {
    setCurrentId(id);
    openProject(id).catch(() => {});
  }, []);

  const addProject = useCallback(async (name) => {
    const created = await createProject(name ? { name } : {});
    setProjects((rows) => [created, ...rows]);
    setCurrentId(created.id);
    return created;
  }, []);

  const replace = (updated) =>
    setProjects((rows) => rows.map((p) => (p.id === updated.id ? updated : p)));

  const renameProject = useCallback(async (id, name) => {
    replace(await updateProject(id, { name }));
  }, []);

  const setArchived = useCallback(async (id, archived) => {
    replace(await updateProject(id, { status: archived ? "archived" : "active" }));
  }, []);

  const removeProject = useCallback(
    async (id) => {
      await deleteProject(id);
      const rest = projects.filter((p) => p.id !== id);
      setProjects(rest);
      if (currentId === id) {
        const next = rest.find((p) => p.status === "active") || rest[0];
        if (next) selectProject(next.id);
        else setCurrentId(null);
      }
    },
    [projects, currentId, selectProject]
  );

  const restore = useCallback(
    async (id) => {
      const restored = await restoreProject(id);
      setProjects((rows) => [restored, ...rows.filter((p) => p.id !== id)]);
      selectProject(restored.id);
      return restored;
    },
    [selectProject]
  );

  const duplicate = useCallback(async (id) => {
    const copy = await duplicateProject(id);
    setProjects((rows) => [copy, ...rows]);
    setCurrentId(copy.id);
    return copy;
  }, []);

  /** Apply a server-side rename (e.g. the welcome chat learned the startup's name). */
  const patchLocal = useCallback((id, changes) => {
    setProjects((rows) => rows.map((p) => (p.id === id ? { ...p, ...changes } : p)));
  }, []);

  const value = useMemo(
    () => ({
      projects,
      currentProject: projects.find((p) => p.id === currentId) || null,
      loading,
      error,
      readOnly,
      refresh,
      selectProject,
      addProject,
      renameProject,
      setArchived,
      removeProject,
      restore,
      duplicate,
      listDeleted: () => listProjects({ deleted: true }),
      patchLocal,
    }),
    [projects, currentId, loading, error, readOnly, refresh, selectProject, addProject, renameProject, setArchived, removeProject, restore, duplicate, patchLocal]
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProjects() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProjects must be used inside ProjectProvider");
  return ctx;
}
