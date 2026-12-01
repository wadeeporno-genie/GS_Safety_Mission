// The learning layer is strictly additive: existing participant snapshots stay unchanged.
// Only new registrants receive these template questions unless an administrator customizes a stage.
const examples = {
  warehouse: [
    ['การเดินใกล้รถยกในคลังสินค้ามีความเสี่ยงหลักอย่างไร?', ['บาดเจ็บจากการชนหรือถูกงารถยกหนีบ','เสียงดังเพียงอย่างเดียว','สินค้าเปลี่ยนสี'], 0, 'รถยกมีจุดอับสายตาและระยะหยุด ต้องแยกเส้นทางคนกับรถยก'],
    ['เมื่อพบคนเดินตัดเส้นทางรถยก ควรทำอย่างไร?', ['รีบเดินผ่านก่อนรถยก','หยุดในพื้นที่ปลอดภัย แจ้งเตือนและใช้ทางเดินที่กำหนด','บอกให้คนเดินวิ่งเร็วขึ้น'],1,'หยุดกิจกรรมเสี่ยงและใช้เส้นทางแยกคนกับรถยกตามมาตรการหน้างาน']
  ],
  workshop: [
    ['เครื่องจักรไม่มีฝาครอบชุดส่งกำลังมีอันตรายใด?', ['เสี่ยงถูกดึงเข้าไปในชิ้นส่วนเคลื่อนที่','ช่วยให้ทำงานเร็วขึ้นเสมอ','มีผลเฉพาะความสวยงาม'],0,'ส่วนหมุนอาจดึงเสื้อผ้า มือ หรืออวัยวะเข้าไปเกิดการบาดเจ็บรุนแรง'],
    ['พบฝาครอบเครื่องจักรไม่พร้อมใช้ ควรทำอย่างไร?', ['ทำต่อจนหมดกะ','หยุดงาน แจ้งผู้รับผิดชอบ และดำเนินการแยกพลังงานตามขั้นตอนก่อนแก้ไข','ใช้มือประคองฝาครอบแทน'],1,'ห้ามปฏิบัติงานกับชิ้นส่วนหมุนที่ไม่มีการ์ดป้องกัน และต้องควบคุมพลังงานก่อนซ่อม']
  ],
  office: [
    ['สายไฟพาดทางเดินในสำนักงานเสี่ยงต่อสิ่งใดมากที่สุด?', ['สะดุดล้มและอาจทำสายไฟเสียหาย','ลดอุณหภูมิห้อง','ทำให้แสงสว่างมากขึ้น'],0,'การสะดุดและสายไฟเสียหายอาจนำไปสู่อุบัติเหตุและไฟฟ้าลัดวงจร'],
    ['เมื่อพบสายไฟขวางทางเดิน ควรทำอย่างไร?', ['เดินข้ามโดยไม่แจ้ง','จัดการให้พ้นทางเดินอย่างปลอดภัยหรือแจ้งผู้รับผิดชอบให้ใช้รางครอบสายที่เหมาะสม','ใช้เทปกระดาษปิดแบบชั่วคราวแล้วไม่ตรวจซ้ำ'],1,'ต้องกำจัดอันตรายหรือควบคุมจุดเสี่ยงตามวิธีที่ได้รับอนุญาต']
  ],
};
export function defaultLearning(stageId) {
  const templates = examples[stageId];
  if (!templates) return null;
  return {
    category: stageId === 'warehouse' ? 'Forklift / Warehouse' : stageId === 'workshop' ? 'Machine / LOTO' : 'Office / Housekeeping',
    risk: { question: templates[0][0], options: templates[0][1], correctIndex: templates[0][2], explanation: templates[0][3] },
    decision: { question: templates[1][0], options: templates[1][1], correctIndex: templates[1][2], explanation: templates[1][3] },
  };
}
export function withLearning(config) {
  return { ...config, learningVersion: 2, stages: config.stages.map(s => ({ ...s, learning: config.learningVersion !== 2 && !s.learning ? defaultLearning(s.id) : s.learning })) };
}
export function clientLearning(stage) {
  if (!stage.learning) return null;
  return { category: stage.learning.category, risk: { question: stage.learning.risk.question, options: stage.learning.risk.options }, decision: { question: stage.learning.decision.question, options: stage.learning.decision.options } };
}
export function trainingScore(result) {
  if (!result.assessment) return null;
  const spotting = result.maxScore > 0 ? Math.round(40 * Math.min(1, result.score / result.maxScore)) : 0;
  return spotting + (result.assessment.risk?.correct ? 30 : 0) + (result.assessment.decision?.correct ? 30 : 0);
}
export function badgeFor(score) {
  if (score >= 90) return 'Safety Master';
  if (score >= 75) return 'Risk Specialist';
  if (score >= 60) return 'Hazard Hunter';
  return 'Safety Rookie';
}
