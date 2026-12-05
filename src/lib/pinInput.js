// Campo de PIN sin autorrelleno del navegador.
// Chrome ignora autocomplete="off" en type="password" y ofrece contraseñas guardadas. Si el navegador
// permite ocultar el texto por CSS se usa un campo de texto enmascarado (no dispara el administrador
// de contraseñas); si no, queda type="password" con autoComplete="new-password".
export const PIN_MASK_OK = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc');

export const pinInputProps = (name = 'pin-code') => ({
  type: PIN_MASK_OK ? 'text' : 'password',
  name,
  inputMode: 'numeric',
  autoComplete: PIN_MASK_OK ? 'off' : 'new-password',
  autoCorrect: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-lpignore': 'true',
  'data-1p-ignore': 'true',
  'data-form-type': 'other',
  style: PIN_MASK_OK ? { WebkitTextSecurity: 'disc' } : undefined,
});
