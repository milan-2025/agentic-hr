/**
 * Shared between server and client. Must NOT live in a "use client" file: a server
 * component importing a value from a client module gets a reference stub, not the value.
 */
export const SIDEBAR_COOKIE = "ahr_sidebar";
