export interface LinkedInteraction {
  keys: readonly string[];
  activeKey: string | null;
  selectedKey: string | null;
  onHover: (key: string | null) => void;
  onFocus: (key: string | null) => void;
  onSelect: (key: string | null) => void;
}

export type InteractionSource = 'chart' | 'table';
type Target = { source: InteractionSource; key: string } | null;
export type LinkedState = { hover: Target; focus: Target; selected: string | null };
export const initialLinkedState: LinkedState = { hover: null, focus: null, selected: null };
export type LinkedAction =
  | { type: 'hover' | 'focus'; source: InteractionSource; key: string | null }
  | { type: 'select'; key: string | null }
  | { type: 'reset' }
  | { type: 'prune'; keys: readonly string[] };

export function linkedReducer(state: LinkedState, action: LinkedAction): LinkedState {
  if (action.type === 'reset') return initialLinkedState;
  if (action.type === 'prune') {
    const valid = new Set(action.keys);
    return {
      hover: state.hover && valid.has(state.hover.key) ? state.hover : null,
      focus: state.focus && valid.has(state.focus.key) ? state.focus : null,
      selected: state.selected && valid.has(state.selected) ? state.selected : null,
    };
  }
  if (action.type === 'select') return { ...state, selected: action.key };
  if (action.type === 'focus' && action.key !== null)
    return { ...state, hover: null, focus: { source: action.source, key: action.key } };
  const previous = state[action.type];
  if (action.key === null && previous?.source !== action.source) return state;
  if (previous?.key === action.key && previous?.source === action.source) return state;
  return {
    ...state,
    [action.type]: action.key === null ? null : { source: action.source, key: action.key },
  };
}

export function visibleSelection(state: LinkedState, keys: readonly string[]) {
  const valid = (key: string | null | undefined) =>
    key != null && keys.includes(key) ? key : null;
  return {
    activeKey: valid(state.hover?.key) ?? valid(state.focus?.key) ?? valid(state.selected),
    selectedKey: valid(state.selected),
  };
}
