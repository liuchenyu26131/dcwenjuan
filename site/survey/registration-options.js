(function () {
  "use strict";

  function chineseNumber(number) {
    const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
    if (number <= 9) return digits[number];
    if (number === 10) return "十";
    if (number < 20) return "十" + digits[number - 10];
    const tens = Math.floor(number / 10);
    const ones = number % 10;
    return (tens === 1 ? "" : digits[tens]) + "十" + (ones ? digits[ones] : "");
  }

  // 正式发布前按经核实的楼栋和户型表修改这里，页面下拉选项会自动重建。
  const config = {
    phases: ["一期", "二期", "暂不确定"],
    maxBuildings: 50,
    maxFloors: 20,
    roomsPerFloor: 8,
  };

  const options = {
    phases: config.phases.map((phase) => ({ value: phase, label: phase })),
    buildings: Array.from({ length: config.maxBuildings }, (_, index) => {
      const number = index + 1;
      return { value: String(number), label: chineseNumber(number) + "栋" };
    }),
    floors: Array.from({ length: config.maxFloors }, (_, index) => {
      const number = index + 1;
      return { value: String(number), label: number + "层" };
    }),
    roomSuffixes: Array.from({ length: config.roomsPerFloor }, (_, index) => {
      const number = String(index + 1).padStart(2, "0");
      return { value: number, label: number + "室" };
    }),
  };

  window.OWNER_REGISTRATION_OPTIONS = Object.freeze({
    config: Object.freeze(config),
    options: Object.freeze(options),
    chineseNumber,
  });
})();
