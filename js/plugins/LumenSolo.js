//=============================================================================
// LumenSolo.js
// 单人角色 / 只能打开背包（10 格）/ 禁用存档、菜单、装备、技能、状态等界面
//=============================================================================
/*:
 * @plugindesc 单人队伍、背包 10 格、只开放背包界面
 * @author Lumenrift
 *
 * @help
 * 玩家永远是单人，不带随从。
 * ESC/菜单键只会打开背包（10 格）；存档、读档、选项、结束游戏、装备、
 * 技能、状态、编队、商店等界面一律屏蔽。
 */
(function() {
    'use strict';

    // ---------- 只有一名角色 ----------
    var _setupStartingMembers = Game_Party.prototype.setupStartingMembers;
    Game_Party.prototype.setupStartingMembers = function() {
        _setupStartingMembers.call(this);
        if (this._actors.length > 1) {
            this._actors = this._actors.slice(0, 1);
        }
        if (this._followers) { this._followers._data = []; if (this._followers.refresh) this._followers.refresh(); }
    };

    // 任何途径加队员都只有第一个生效
    var _addActor = Game_Party.prototype.addActor;
    Game_Party.prototype.addActor = function(actorId) {
        if (this._actors.length >= 1 && this._actors.indexOf(actorId) < 0) return;
        _addActor.call(this, actorId);
        if (this._followers) { this._followers._data = []; if (this._followers.refresh) this._followers.refresh(); }
    };

    // 随从不显示
    Game_Party.prototype.leader = function() {
        var actors = this._actors.filter(function(id) { return id > 0; });
        if (actors.length > 0) return $gameActors.actor(actors[0]);
        return null;
    };

    // ---------- 背包 10 格 ----------
    Game_Party.prototype.maxItems = function() {
        return 10;
    };

    // ---------- 只开背包，其它界面一律屏蔽 ----------
    Scene_Map.prototype.callMenu = function() {
        SceneManager.push(Scene_Item);
    };

    var _SceneManager_push = SceneManager.push;
    SceneManager.push = function(sceneClass) {
        if (sceneClass === Scene_Menu) {
            return _SceneManager_push.call(this, Scene_Item);
        }
        var banned = [Scene_Save, Scene_Load, Scene_Options, Scene_GameEnd,
            Scene_Equip, Scene_Skill, Scene_Status, Scene_Formation, Scene_Shop];
        if (banned.indexOf(sceneClass) >= 0) return;
        _SceneManager_push.call(this, sceneClass);
    };

    // 标题界面禁止读档/选项
    if (window.DataManager) {
        DataManager.isAnySavefileExists = function() { return false; };
    }
    var _Scene_Title_createCommandWindow = Scene_Title.prototype.createCommandWindow;
    Scene_Title.prototype.createCommandWindow = function() {
        _Scene_Title_createCommandWindow.call(this);
        this._commandWindow.setHandler('continue', function() {
            this._commandWindow.activate();
        });
        this._commandWindow.setHandler('options', function() {
            this._commandWindow.activate();
        });
    };

    // 屏蔽 F5/F12 之类无关按键不处理，保留默认
})();
