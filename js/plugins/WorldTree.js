//=============================================================================
// WorldTree.js
// 三层世界：变体(8) → 区域(9) → 地图(5)，共 360 张
// id = (v-1)*45 + (r-1)*5 + m        名字 = V{v}-R{r}-M{m}
//=============================================================================
/*:
 * @plugindesc 三层世界（变体/区域/地图）的编号换算与跨层传送
 * @author Lumenrift
 *
 * @help
 * 编号：id = (v-1)*45 + (r-1)*5 + m      坐标名：V{v}-R{r}-M{m}
 *   v = (四时-1)*2 + 阴阳（春阴=1 春阳=2 夏阴=3 … 冬阳=8）
 *   r = 九宫 1..9（坎一 坤二 震三 巽四 中五 乾六 兑七 艮八 离九）
 *   m = 五行 1..5（木 火 土 金 水）
 *
 * 编辑器里的显示名是「春/阴/坎一/木」这样的树，坐标名只在代码里用。
 *
 * 事件里用脚本写一行就能跨层传送：
 *
 *   WorldTree.transfer('V3-R5-M2')        传送到该图（落点 8,6）
 *   WorldTree.transfer('V3-R5-M2', 4, 3)  指定落点
 *   WorldTree.transfer('R5-M2')           省略变体 = 当前变体里的同名区域
 *   WorldTree.mapId(3, 5, 2)              → 112
 *   WorldTree.info(112)                   → {v:3,r:5,m:2,mapId:112,name:'V3-R5-M2'}
 *   WorldTree.current()                   → 当前图的三层信息
 *   WorldTree.parentOf(112)               → {type:'region', id:5, key:'R5', variant:3}
 *   WorldTree.siblingsOf(112)             → 同区域另外 4 张
 *   WorldTree.sameSpotIn(112, 7)          → 变体 7 里同一块的那张
 *   WorldTree.hiddenVariant(3)            → 381（夏阴那张隐藏区）
 *   WorldTree.hiddenPalace(3, 5)          → 386（夏阴·中五这张隐藏区）
 *
 * 360 张叶子 = 正常地图；361–440 是容器节点，本身就是隐藏区域。
 *
 * 事件指令「场所移动」也能用，只是编辑器里要从 360 条里手动找；
 * 用名字传送以后改编号、重排地图都不会断。
 */

(function() {
    'use strict';

    var V = 8;      // 变体数
    var R = 9;      // 每变体的区域数
    var M = 5;      // 每区域的地图数
    var PER_VARIANT = R * M;    // 45
    var TOTAL = V * PER_VARIANT; // 360

    function split(id) {
        id = Number(id);
        if (!id || id < 1 || id > TOTAL) return null;
        var v = Math.floor((id - 1) / PER_VARIANT) + 1;
        var rest = id - (v - 1) * PER_VARIANT;
        var r = Math.floor((rest - 1) / M) + 1;
        var m = rest - (r - 1) * M;
        return { v: v, r: r, m: m, mapId: id,
                 name: 'V' + v + '-R' + r + '-M' + m };
    }

    function mapId(v, r, m) {
        v = Number(v); r = Number(r); m = Number(m);
        if (!(v >= 1 && v <= V && r >= 1 && r <= R && m >= 1 && m <= M)) return 0;
        return (v - 1) * PER_VARIANT + (r - 1) * M + m;
    }

    function resolve(target) {
        if (typeof target === 'number') return target;
        var s = String(target || '').toUpperCase();
        var hit = /^V(\d+)-R(\d+)-M(\d+)$/.exec(s);
        if (hit) return mapId(hit[1], hit[2], hit[3]);
        hit = /^R(\d+)-M(\d+)$/.exec(s);
        if (hit) {
            var cur = split($gameMap.mapId());
            return mapId(cur ? cur.v : 1, hit[1], hit[2]);
        }
        return 0;
    }

    function transfer(target, x, y) {
        var id = resolve(target);
        if (!id) {
            console.warn('[WorldTree] 解析失败：' + target);
            return false;
        }
        $gamePlayer.reserveTransfer(id,
            (x === undefined ? 8 : x),
            (y === undefined ? 6 : y), 2, 0);
        return true;
    }

    function siblingsOf(id) {
        var s = split(id);
        if (!s) return [];
        var out = [];
        for (var m = 1; m <= M; m++) {
            if (m !== s.m) out.push(mapId(s.v, s.r, m));
        }
        return out;
    }

    window.WorldTree = {
        V: V, R: R, M: M, TOTAL: TOTAL,
        split: split,
        info: split,
        mapId: mapId,
        resolve: resolve,
        transfer: transfer,
        current: function() { return split($gameMap.mapId()); },
        parentOf: function(id) {
            var s = split(id);
            return s ? { type: 'region', id: s.r, key: 'R' + s.r, variant: s.v } : null;
        },
        childrenOf: function() { return []; },
        siblingsOf: siblingsOf,
        sameSpotIn: function(id, v) {
            var s = split(id);
            return s ? mapId(v, s.r, s.m) : 0;
        },
        // 容器节点 = 隐藏区域（361..440，每 10 个一组：变体 + 9 个九宫）
        hiddenVariant: function(v) {
            return 361 + (Number(v) - 1) * (R + 1);
        },
        hiddenPalace: function(v, r) {
            return 361 + (Number(v) - 1) * (R + 1) + Number(r);
        },
        isHidden: function(id) { return Number(id) > 360; }
    };
})();
