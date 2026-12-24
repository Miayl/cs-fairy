import { describe, expect, it } from 'vitest';
import {
  getStitchSymbolByCharacter,
  getStitchSymbolById,
  normalizeStitchSymbolId,
  STITCH_SYMBOLS,
} from './stitch-symbols';

describe('bundled stitch symbol library', () => {
  it('contains curated symbols plus digits and letters with unique vector paths', () => {
    expect(STITCH_SYMBOLS.length).toBeGreaterThanOrEqual(200);
    expect(STITCH_SYMBOLS.length).toBeLessThanOrEqual(300);
    const ids = STITCH_SYMBOLS.map((symbol) => symbol.id);
    const characters = STITCH_SYMBOLS.map((symbol) => symbol.character).filter(
      (character): character is string => typeof character === 'string',
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(characters).size).toBe(characters.length);
    for (const symbol of STITCH_SYMBOLS) {
      expect(symbol.id).toMatch(/^(u[0-9a-f]{4}|x-[0-9a-f]{8})$/);
      if (symbol.character !== undefined) {
        expect(Array.from(symbol.character)).toHaveLength(1);
      }
      expect(symbol.name.length).toBeGreaterThan(0);
      expect(symbol.category.length).toBeGreaterThan(0);
      expect(symbol.path.startsWith('M')).toBe(true);
      expect(symbol.path.endsWith('Z')).toBe(true);
    }
  });

  it('offers digits and uppercase letters as chart symbols', () => {
    for (const character of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      expect(getStitchSymbolByCharacter(character)?.path.length).toBeGreaterThan(0);
    }
    expect(getStitchSymbolByCharacter('4')).toMatchObject({
      id: 'u0034',
      name: 'Ziffer 4',
      category: 'Zahlen',
    });
    expect(getStitchSymbolByCharacter('6')).toMatchObject({
      id: 'u0036',
      name: 'Ziffer 6',
    });
    expect(getStitchSymbolByCharacter('N')).toMatchObject({
      id: 'u004e',
      name: 'Buchstabe N',
      category: 'Buchstaben',
    });
    expect(getStitchSymbolByCharacter('S')).toMatchObject({
      id: 'u0053',
      name: 'Buchstabe S',
    });
  });

  it('offers bold uppercase letters alongside regular letters', () => {
    for (let index = 0; index < 26; index += 1) {
      const letter = String.fromCharCode(65 + index);
      const symbol = getStitchSymbolById(`ue${index.toString(16).padStart(3, '0')}`);
      expect(symbol).toMatchObject({
        name: `Buchstabe ${letter} (fett)`,
        category: 'Buchstaben',
      });
      expect(symbol?.character).toBeUndefined();
      expect(symbol?.path.length).toBeGreaterThan(0);
      expect(symbol?.path).not.toBe(getStitchSymbolByCharacter(letter)?.path);
    }
    expect(getStitchSymbolByCharacter('A')?.name).toBe('Buchstabe A');
  });

  it('offers a small filled dot and omits the removed complex symbols', () => {
    expect(getStitchSymbolByCharacter('•')).toMatchObject({
      id: 'u2022',
      name: 'Kleiner gefüllter Punkt',
      category: 'Geometrie & Formen',
    });
    const removedNames = [
      'Gestrichelter Kreis',
      'Leere Blüte',
      'Blütenumriss',
      'Sternchen',
      'Kreuz mit Umriss',
      'Umrissenes Kreuz',
      'Tatzenkreuz',
      'Davidstern',
      'Deshalb',
      'Weil',
      'Würfel 1',
      'Würfel 2',
      'Würfel 3',
      'Würfel 4',
      'Würfel 5',
      'Würfel 6',
      'Sechsstrahliger Stern leer',
      'Stern dick',
      'Stern schattiert',
      'Stern mit Wirbel',
      'Leerer Strahlenstern',
      'Einfacher Strich',
      'Doppelstrich',
      'Stern mit Umriss',
      'Angekreuztes Kästchen',
      'Angekreuztes Kreuzkästchen',
      'Leeres Kästchen',
      'Umrandetes Kreuz',
    ];
    for (const name of removedNames) {
      expect(STITCH_SYMBOLS.some((symbol) => symbol.name === name)).toBe(false);
    }
    expect(getStitchSymbolById('u2738')).toMatchObject({
      name: 'Sechsstrahliger Stern dick',
      category: 'Sterne & Blüten',
    });
    expect(STITCH_SYMBOLS.some((symbol) => symbol.category.includes('Würfel'))).toBe(false);
  });

  it('offers short arrows in all eight directions', () => {
    const expected = [
      ['ue01a', 'Kurzer Pfeil oben'],
      ['ue01b', 'Kurzer Pfeil unten'],
      ['ue01c', 'Kurzer Pfeil links'],
      ['ue01d', 'Kurzer Pfeil rechts'],
      ['ue01e', 'Kurzer Pfeil oben links'],
      ['ue01f', 'Kurzer Pfeil oben rechts'],
      ['ue020', 'Kurzer Pfeil unten rechts'],
      ['ue021', 'Kurzer Pfeil unten links'],
    ] as const;
    for (const [id, name] of expected) {
      const symbol = getStitchSymbolById(id);
      expect(symbol).toMatchObject({ name, category: 'Pfeile' });
      expect(symbol?.path.startsWith('M')).toBe(true);
      expect(symbol?.path.endsWith('Z')).toBe(true);
    }
    expect(getStitchSymbolByCharacter('↑')?.name).toBe('Pfeil oben');
  });

  it('offers filled and outlined slanted capsule symbols', () => {
    const filled = getStitchSymbolById('ue022');
    const outline = getStitchSymbolById('ue023');
    expect(filled).toMatchObject({
      name: 'Schräge Kapsel gefüllt',
      category: 'Geometrie & Formen',
    });
    expect(outline).toMatchObject({
      name: 'Schräge Kapsel leer',
      category: 'Geometrie & Formen',
    });
    expect(filled?.path).not.toBe(outline?.path);
    expect(outline?.path.match(/M/g)).toHaveLength(2);
  });

  it('offers filled and outlined ring-with-stem symbols', () => {
    const filled = getStitchSymbolById('ue024');
    const outline = getStitchSymbolById('ue025');
    expect(filled).toMatchObject({
      name: 'Ring mit schrägem Stiel gefüllt',
      category: 'Geometrie & Formen',
    });
    expect(outline).toMatchObject({
      name: 'Ring mit schrägem Stiel leer',
      category: 'Geometrie & Formen',
    });
    expect(filled?.path).not.toBe(outline?.path);
    expect(outline?.path.match(/M/g)).toHaveLength(2);
  });

  it('offers a slanted bold H', () => {
    const symbol = getStitchSymbolById('ue026');
    expect(symbol).toMatchObject({
      name: 'Schräges H (fett)',
      category: 'Buchstaben',
    });
    expect(symbol?.path.startsWith('M')).toBe(true);
    expect(symbol?.path.endsWith('Z')).toBe(true);
  });

  it('offers slanted branch and filled circle with diagonal line symbols', () => {
    const branch = getStitchSymbolById('ue027');
    const mirrored = getStitchSymbolById('ue028');
    const circleLine = getStitchSymbolById('ue029');
    expect(branch).toMatchObject({
      name: 'Schräger Abzweig',
      category: 'Geometrie & Formen',
    });
    expect(mirrored).toMatchObject({
      name: 'Schräger Abzweig gespiegelt',
      category: 'Geometrie & Formen',
    });
    expect(circleLine).toMatchObject({
      name: 'Gefüllter Kreis mit Schräglinie',
      category: 'Geometrie & Formen',
    });
    expect(branch?.path).not.toBe(mirrored?.path);
    for (const symbol of [branch, mirrored, circleLine]) {
      expect(symbol?.path.startsWith('M')).toBe(true);
      expect(symbol?.path.endsWith('Z')).toBe(true);
    }
  });

  it('offers a hollow ring with a square-ended slanted bar', () => {
    const symbol = getStitchSymbolById('ue030');
    expect(symbol).toMatchObject({
      name: 'Ring mit schrägem Balken',
      category: 'Geometrie & Formen',
    });
    expect(symbol?.path.match(/M/g)).toHaveLength(3);
    expect(symbol?.path.endsWith('Z')).toBe(true);
  });

  it('offers the new geometric symbols and omits the old sand glass', () => {
    const expected = [
      ['ue031', 'Dreistrahl auf Balken'],
      ['ue032', 'Gefülltes Dreieck mit Stiel und Balken'],
      ['ue033', 'Gefülltes Doppeldreieck'],
      ['ue034', 'Leeres Dreieck mit Stiel und Balken'],
    ] as const;
    for (const [id, name] of expected) {
      const symbol = getStitchSymbolById(id);
      expect(symbol).toMatchObject({ name, category: 'Geometrie & Formen' });
      expect(symbol?.path.startsWith('M')).toBe(true);
      expect(symbol?.path.endsWith('Z')).toBe(true);
    }
    expect(getStitchSymbolById('x-83d6f4e7')).toBeUndefined();
    expect(STITCH_SYMBOLS.some((symbol) => symbol.name === 'Sanduhr')).toBe(false);
    expect(getStitchSymbolById('ue035')).toMatchObject({
      name: 'Doppel-W',
      category: 'Buchstaben',
    });
    expect(getStitchSymbolById('ue037')).toMatchObject({
      name: 'Hexenhut',
      category: 'Wetter & Gegenstände',
    });
  });

  it('offers the double arrow and filled-triangle arrows in eight directions', () => {
    const doubleArrow = getStitchSymbolById('ue036');
    expect(doubleArrow).toMatchObject({
      name: 'Doppelpfeil mit gefüllten Dreiecken',
      category: 'Pfeile',
    });
    const directions = [
      ['ue038', 'unten links'],
      ['ue039', 'links'],
      ['ue040', 'oben links'],
      ['ue041', 'oben'],
      ['ue042', 'oben rechts'],
      ['ue043', 'rechts'],
      ['ue044', 'unten rechts'],
      ['ue045', 'unten'],
    ] as const;
    for (const [id, direction] of directions) {
      const symbol = getStitchSymbolById(id);
      expect(symbol).toMatchObject({
        name: `Pfeil mit gefülltem Dreieck ${direction}`,
        category: 'Pfeile',
      });
      expect(symbol?.path.startsWith('M')).toBe(true);
      expect(symbol?.path.endsWith('Z')).toBe(true);
    }
  });

  it('resolves symbols by id and legacy unicode character', () => {
    const star = getStitchSymbolById('u2605');
    expect(star).toMatchObject({ character: '★', name: 'Gefüllter Stern' });
    expect(getStitchSymbolByCharacter('★')?.id).toBe('u2605');
    expect(normalizeStitchSymbolId(' u2605 ')).toBe('u2605');
    expect(normalizeStitchSymbolId('u2605\uFE0E')).toBeUndefined();
    expect(normalizeStitchSymbolId('unknown')).toBeUndefined();
  });
});
