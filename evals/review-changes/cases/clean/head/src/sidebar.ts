import { shorten } from "./shorten.ts";

const NAME_LENGTH = 24;

export interface Project {
  name: string;
  openTasks: number;
}

export function sidebarEntry(project: Project): string {
  return `${shorten(project.name, NAME_LENGTH)} (${project.openTasks})`;
}
