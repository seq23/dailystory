/**
 * The personal-information check now really stops a story, so it must not stop
 * ordinary wishes. All wishes here are made up.
 */
import { describe, expect, it } from 'vitest';
import { InputSanitizer } from '@/utils/inputSanitizer';

const ORDINARY = [
  'a dragon who is 7',
  'my dog Max',
  '200 stars',
  'a dolphin who is scared of the dark',
  'a secret garden behind the wall',
  'a birthday party for a bear',
  'a mouse who wants to meet a lion',
  'a puppy who wants to find a home',
  'a kite that flies high',
  'a frog who can jump really high',
  '3 little birds learning to sing',
  '2 mice who run away to sea',
  'a 7 year old brave knight',
  '7 dogs who find a way',
  '3 pigs go to a magic place',
  '5 ducks walking down the road',
  '4 friends who drive a red car',
  'a cat that hides in my house',
  'a boy who calls his puppy home',
  'the last dinosaur who forgot his name',
  'a wonderful fox with a funny name',
  'a robot with 1000 buttons',
  'a spaceship in the year 3000',
  'a rocket that counts down 5 4 3 2 1',
  'a turtle who is 100 years old',
  '10 penguins and 2 seals on an iceberg',
  'a unicorn who loves strawberry pancakes',
  'a soccer team of hamsters',
  'my sister and I find a treasure map',
  'a princess who fixes trucks',
  'a sleepy owl who cannot sleep',
  'trains, planets and a purple elephant',
  'a shark who is a dentist',
  'two best friends build a fort',
  'a snowman who wants to see summer',
  'a girl with 8 balloons and 1 wish',
  'a library where the books talk at night',
  'my grandma bakes a giant cake with me',
  'a tiny knight and a very big sandwich',
  'a dragon who is 7 and learns to share his toys with a tiny blue robot at the big city library on a rainy day',
  'a dog named Biscuit\nTarget vocabulary: brave, gentle, curious',
  'a story about where penguins live',
  '3 friends drive to the park',
  // The values the app's own pickers put on the form.
  'the neighborhood park',
  'a friendly puppy',
  'first day of school',
  'a cheerful school',
  'improve-english-reading',
  'mom, dad, home, bed, food, love',
];

const PERSONAL = [
  'make a story about me, I live at 12 Oak Street',
  'a story at 12 oak st',
  'we are at 1600 Maple Avenue',
  'go to 42 Wallaby Way',
  'visit 123 Martin Luther King Jr Blvd',
  'the house at 5 Elm Tree Rd',
  'I live at 4120 Maple',
  'my house is at Maple Hill',
  'where I live',
  'call me at 555-1234',
  'my number is 555 123 4567',
  'my zip is 90210',
  'five five five one two one two',
  'email me at kid@example.com',
  'meet me at the park',
  'find me after class',
  'my phone number',
  'my last name is Testerson',
  'my full name is Ann Testerson',
  'my birthday is May 5',
  'born on 5/12/2018',
  'the password is banana',
  'a story at Oak Elementary',
  'I go to Lincoln High School',
  'I go to Lincoln High',
  'a long story '.repeat(12) + 'and I live at 12 Oak Street',
];

describe('the personal-information check', () => {
  it.each(ORDINARY)('lets an ordinary wish through: %s', (wish) => {
    expect(InputSanitizer.validateChildSafeInput(wish, 'general').issues).toEqual([]);
  });

  it.each(PERSONAL)('still stops: %s', (wish) => {
    expect(InputSanitizer.validateChildSafeInput(wish, 'general').isValid).toBe(false);
  });

  it('never repeats what was typed in its message', () => {
    for (const wish of PERSONAL) {
      const said = InputSanitizer.validateChildSafeInput(wish, 'general').issues.join(' ');
      for (const piece of ['Oak', 'Maple', '555', '90210', 'Testerson', 'banana', 'kid@']) {
        expect(said).not.toContain(piece);
      }
    }
  });
});
