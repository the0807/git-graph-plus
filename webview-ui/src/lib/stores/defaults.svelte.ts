import { DEFAULT_MODAL_DEFAULTS, resolveModalDefaults, type ModalDefaults } from '../defaults-shape';

class DefaultsStore {
  current = $state<ModalDefaults>(structuredClone(DEFAULT_MODAL_DEFAULTS));

  set(raw: unknown) {
    this.current = resolveModalDefaults(raw);
  }
}

export const defaultsStore = new DefaultsStore();
