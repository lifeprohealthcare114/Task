import React from 'react';
import { useApp } from './useApp';
import ProjectDetailModal from '../components/modals/ProjectDetailModal';
import TaskDetailModal from '../components/modals/TaskDetailModal';
import { NewProjectModal, EditProjectModal } from '../components/modals/ProjectModals';
import { NewTaskModal, EditTaskModal } from '../components/modals/TaskModals';
import WeeklySummaryModal from '../components/modals/WeeklySummaryModal';
import CompanySetupModal from '../components/modals/CompanySetupModal';
import RequestAccessModal from '../components/modals/RequestAccessModal';
import { fd, dt, TD } from '../utils/dateUtils';

export function useWorkspaceModals() {
  const { S, openModal } = useApp();

  const openProj = (id) => {
    const p = S.projects.find((x) => x.id === id);
    if (!p) return;
    openModal(p.n, () => (
      <ProjectDetailModal
        projectId={id}
        onOpenTask={openTask}
        onEditProject={editProj}
        onAddTask={addTask}
      />
    ));
  };

  const openTask = (id) => {
    const t = S.tasks.find((x) => x.id === id);
    if (!t) return;
    openModal(t.t, () => (
      <TaskDetailModal
        taskId={id}
        onEditTask={editTask}
      />
    ));
  };

  const addProj = () => {
    openModal('New project', ({ closeModal: cm }) => (
      <NewProjectModal onClose={cm} />
    ));
  };

  const editProj = (id) => {
    const p = S.projects.find((x) => x.id === id);
    if (!p) return;
    openModal(`Edit ${p.n}`, ({ closeModal: cm }) => (
      <EditProjectModal projectId={id} onClose={cm} />
    ));
  };

  const addTask = (projectId) => {
    openModal('New task', ({ closeModal: cm }) => (
      <NewTaskModal projectId={projectId} onClose={cm} />
    ));
  };

  const editTask = (id) => {
    openModal('Edit task', ({ closeModal: cm }) => (
      <EditTaskModal taskId={id} onClose={cm} />
    ));
  };

  const openWeekly = () => {
    openModal(`Weekly summary · ${fd(dt(-6))} to ${fd(TD)}`, () => (
      <WeeklySummaryModal />
    ));
  };

  const openAccess = () => {
    openModal('Request access', ({ closeModal: cm }) => (
      <RequestAccessModal onClose={cm} />
    ));
  };

  const openWiz = (step = 1) => {
    openModal('Set up your company', ({ closeModal: cm }) => (
      <CompanySetupModal initialStep={step} onClose={cm} />
    ));
  };

  return {
    openProj,
    openTask,
    addProj,
    editProj,
    addTask,
    editTask,
    openWeekly,
    openAccess,
    openWiz,
  };
}
