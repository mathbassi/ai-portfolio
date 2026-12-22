let supported: boolean | undefined;

/** True when a hardware-friendly WebGL2 context can be created. Safe to call during SSR. */
export function supportsWebGL(): boolean {
  if (supported !== undefined) return supported;
  if (typeof document === 'undefined') return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    supported = gl !== null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    supported = false;
  }
  return supported;
}
