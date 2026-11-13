const { colorSessions } = require('../scripts/populateManualTestingData');

describe('manual testing timetable preparation', () => {
  it('assigns every required component session without clashes in any student course set', () => {
    const catalog = [
      { code: 'A', lectureHours: 4, tutorialHours: 2, labHours: 0 },
      { code: 'B', lectureHours: 2, tutorialHours: 2, labHours: 3 },
      { code: 'C', lectureHours: 3, tutorialHours: 0, labHours: 2 },
    ];
    const selections = { first: ['A', 'B'], second: ['B', 'C'], third: ['A', 'C'] };
    const colors = colorSessions(selections, catalog);
    expect(Object.keys(colors)).toHaveLength(10);
    expect(Object.keys(colors).filter((key) => key.startsWith('B|Lab|'))).toHaveLength(2);
    for (const codes of Object.values(selections)) {
      const assigned = Object.entries(colors).filter(([key]) => codes.includes(key.split('|')[0])).map(([, period]) => period);
      expect(new Set(assigned).size).toBe(assigned.length);
      expect(assigned.every((period) => period >= 0 && period < 30)).toBe(true);
    }
  });

  it('refuses an impossible timetable rather than creating overlapping sessions', () => {
    expect(() => colorSessions({ student: ['A'] }, [{ code: 'A', lectureHours: 62 }])).toThrow('more than 30');
  });
});
