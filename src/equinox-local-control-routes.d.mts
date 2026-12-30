export function allowedUiOperation(method:string,route:string):boolean;
export function allowedDesktopUiOperation(method:string,route:string):boolean;

export type ControlPresentationView = "summary" | "overview" | "browser" | "setup" | "tasks" | "activity" | "permissions";
export function controlPresentationView(route:unknown):ControlPresentationView|null;
