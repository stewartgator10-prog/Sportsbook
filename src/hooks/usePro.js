import { useEffect, useState } from 'react';
import { getPro, onPro, setPro } from '../lib/plain.js';

// Simple view (plain words first) or Pro view (the classic odds grid), remembered per device.
export function usePro() {
  const [pro, set] = useState(getPro);
  useEffect(() => onPro(set), []);
  return [pro, setPro];
}
