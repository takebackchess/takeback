/** Sent on the window when you play a legal move on a puzzle's or a lesson's board (PuzzleBoard, GameLesson). */
export const MOVE_EVENT = 'blindspot:move';
export const sendMove = () => { window.dispatchEvent(new Event(MOVE_EVENT)); };
