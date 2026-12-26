import type { Paper } from '@uninote/core';
import { useOutletContext } from 'react-router';

/** The open paper. Only inside a paper tab. */
export const usePaper = () => useOutletContext<Paper>();
