const DEFAULTS = {
  overlap: true,
  onError: (error) => console.error(error),
};

export const withDefaults = (options = {}) => ({ ...DEFAULTS, ...options });
