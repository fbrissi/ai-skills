export interface Project {
  name: string;
  openTasks: number;
}

export function sidebarEntry(project: Project): string {
  return `${project.name} (${project.openTasks})`;
}
