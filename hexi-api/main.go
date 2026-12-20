package main

import (
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

var (
	allowedOrigins = map[string]bool{
		"https://sps.yy-gp.com":           true,
		"https://hexi.ominivita.ltd:8443": true,
	}
	capacities = map[string]bool{
		"业主本人": true, "共有权人推选代表": true, "单位业主授权代表": true, "业主书面委托代理人": true,
	}
	buildingNames = []string{"零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十", "二十一", "二十二", "二十三", "二十四", "二十五", "二十六", "二十七", "二十八", "二十九", "三十", "三十一", "三十二", "三十三", "三十四", "三十五", "三十六", "三十七", "三十八", "三十九", "四十", "四十一", "四十二", "四十三", "四十四", "四十五", "四十六", "四十七", "四十八", "四十九", "五十"}
	suffixPattern = regexp.MustCompile(`^0[1-8]$`)
)

type app struct {
	db            *sql.DB
	adminToken    string
	reviewerToken string
}

type registrationInput struct {
	Phase               string  `json:"phase"`
	Building            int     `json:"building"`
	Floor               int     `json:"floor"`
	RoomSuffix          string  `json:"roomSuffix"`
	CertificateArea     float64 `json:"certificateArea"`
	ParticipantName     string  `json:"participantName"`
	ParticipantCapacity string  `json:"participantCapacity"`
}

type household struct {
	ID                  int64   `json:"id"`
	Receipt             string  `json:"receipt"`
	HouseholdKey        string  `json:"householdKey"`
	Phase               string  `json:"phase"`
	Building            int     `json:"building"`
	BuildingDisplay     string  `json:"buildingDisplay"`
	Floor               int     `json:"floor"`
	RoomSuffix          string  `json:"roomSuffix"`
	RoomNumber          string  `json:"roomNumber"`
	RoomDisplay         string  `json:"roomDisplay"`
	CertificateArea     float64 `json:"certificateArea"`
	ParticipantName     string  `json:"participantName"`
	ParticipantCapacity string  `json:"participantCapacity"`
	Status              string  `json:"status"`
	CreatedAt           string  `json:"createdAt"`
	UpdatedAt           string  `json:"updatedAt"`
}

func envOr(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func readToken() string {
	if path := strings.TrimSpace(os.Getenv("ADMIN_TOKEN_FILE")); path != "" {
		if data, err := os.ReadFile(path); err == nil {
			return strings.TrimSpace(string(data))
		}
	}
	return strings.TrimSpace(os.Getenv("ADMIN_TOKEN"))
}

func readReviewerToken() string {
	if path := strings.TrimSpace(os.Getenv("REVIEWER_TOKEN_FILE")); path != "" {
		if data, err := os.ReadFile(path); err == nil {
			return strings.TrimSpace(string(data))
		}
	}
	return strings.TrimSpace(os.Getenv("REVIEWER_TOKEN"))
}

func openDB(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	schema := `
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS households (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 receipt TEXT NOT NULL UNIQUE,
 household_key TEXT NOT NULL UNIQUE,
 phase TEXT NOT NULL CHECK (phase IN ('一期','二期')),
 building INTEGER NOT NULL CHECK (building BETWEEN 1 AND 50),
 floor INTEGER NOT NULL CHECK (floor BETWEEN 1 AND 20),
 room_suffix TEXT NOT NULL,
 room_number TEXT NOT NULL,
 certificate_area REAL NOT NULL CHECK (certificate_area > 0),
 participant_name TEXT NOT NULL,
 participant_capacity TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified')),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_households_phase_building ON households(phase,building,status);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 actor TEXT NOT NULL,
 actor_role TEXT NOT NULL,
 action TEXT NOT NULL,
 target_type TEXT NOT NULL,
 target_id TEXT NOT NULL,
 old_value TEXT NOT NULL DEFAULT '',
 new_value TEXT NOT NULL DEFAULT '',
 reason TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at,id);
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('eligible_total','0',datetime('now'));
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('total_area','0',datetime('now'));
`
	if _, err = db.Exec(schema); err != nil {
		db.Close()
		return nil, err
	}
	for _, statement := range []string{
		"ALTER TABLE households ADD COLUMN voided_at TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE households ADD COLUMN void_reason TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE households ADD COLUMN voided_by TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE households ADD COLUMN original_household_key TEXT NOT NULL DEFAULT ''",
	} {
		if _, err = db.Exec(statement); err != nil && !strings.Contains(strings.ToLower(err.Error()), "duplicate column") {
			db.Close()
			return nil, err
		}
	}
	return db, nil
}

func (a *app) cors(w http.ResponseWriter, r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin != "" && allowedOrigins[origin] {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Max-Age", "86400")
	}
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return true
	}
	return false
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func decodeJSON(w http.ResponseWriter, r *http.Request, value any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(value); err != nil {
		return errors.New("请求 JSON 格式无效")
	}
	if decoder.Decode(&struct{}{}) != io.EOF {
		return errors.New("请求只能包含一个 JSON 对象")
	}
	return nil
}

func validate(input registrationInput) (registrationInput, error) {
	input.Phase = strings.TrimSpace(input.Phase)
	input.RoomSuffix = strings.TrimSpace(input.RoomSuffix)
	input.ParticipantName = strings.TrimSpace(input.ParticipantName)
	input.ParticipantCapacity = strings.TrimSpace(input.ParticipantCapacity)
	if input.Phase != "一期" && input.Phase != "二期" {
		return input, errors.New("期数无效")
	}
	if input.Building < 1 || input.Building > 50 {
		return input, errors.New("栋数无效")
	}
	if input.Floor < 1 || input.Floor > 20 {
		return input, errors.New("楼层无效")
	}
	if !suffixPattern.MatchString(input.RoomSuffix) {
		return input, errors.New("房号尾号无效")
	}
	if math.IsNaN(input.CertificateArea) || math.IsInf(input.CertificateArea, 0) || input.CertificateArea <= 0 || input.CertificateArea > 100000 || math.Abs(input.CertificateArea*100-math.Round(input.CertificateArea*100)) > 1e-7 {
		return input, errors.New("房产证面积无效")
	}
	nameLength := len([]rune(input.ParticipantName))
	if nameLength < 1 || nameLength > 30 {
		return input, errors.New("参与人姓名无效")
	}
	if !capacities[input.ParticipantCapacity] {
		return input, errors.New("参与人身份无效")
	}
	return input, nil
}

func randomReceipt() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func (a *app) register(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "message": "仅支持 POST"})
		return
	}
	var input registrationInput
	if err := decodeJSON(w, r, &input); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "code": "INVALID_JSON", "message": err.Error()})
		return
	}
	input, err := validate(input)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "code": "VALIDATION_ERROR", "message": err.Error()})
		return
	}
	receipt, err := randomReceipt()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "message": "回执生成失败"})
		return
	}
	key := fmt.Sprintf("%s|%d|%d|%s", input.Phase, input.Building, input.Floor, input.RoomSuffix)
	now := time.Now().Format(time.RFC3339)
	result, err := a.db.Exec(`INSERT INTO households(receipt,household_key,phase,building,floor,room_suffix,room_number,certificate_area,participant_name,participant_capacity,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?,?)`,
		receipt, key, input.Phase, input.Building, input.Floor, input.RoomSuffix, strconv.Itoa(input.Floor)+input.RoomSuffix, input.CertificateArea, input.ParticipantName, input.ParticipantCapacity, now, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique constraint") {
			writeJSON(w, http.StatusConflict, map[string]any{"ok": false, "code": "HOUSEHOLD_ALREADY_REGISTERED", "message": "该户已经登记，不能重复提交"})
			return
		}
		log.Printf("register insert failed: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "code": "DATABASE_ERROR", "message": "登记暂时无法保存，请稍后重试"})
		return
	}
	if id, idErr := result.LastInsertId(); idErr == nil {
		a.audit("登记申请人", "owner", "SUBMIT", "household", strconv.FormatInt(id, 10), "", "pending", "业主通过公开页面自行提交")
	}
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "status": "pending", "receipt": receipt, "message": "登记已提交，等待管理员核验"})
}

func (a *app) progress(w http.ResponseWriter) {
	var eligible int
	_ = a.db.QueryRow(`SELECT CAST(value AS INTEGER) FROM settings WHERE key='eligible_total'`).Scan(&eligible)
	var totalArea float64
	_ = a.db.QueryRow(`SELECT CAST(value AS REAL) FROM settings WHERE key='total_area'`).Scan(&totalArea)
	var totalBuildings, totalHouseholds, soldHouseholds, unsoldHouseholds int
	var soldArea, unsoldArea float64
	_ = a.db.QueryRow(`SELECT CAST(value AS INTEGER) FROM settings WHERE key='total_buildings'`).Scan(&totalBuildings)
	_ = a.db.QueryRow(`SELECT CAST(value AS INTEGER) FROM settings WHERE key='total_households'`).Scan(&totalHouseholds)
	_ = a.db.QueryRow(`SELECT CAST(value AS INTEGER) FROM settings WHERE key='sold_households'`).Scan(&soldHouseholds)
	_ = a.db.QueryRow(`SELECT CAST(value AS INTEGER) FROM settings WHERE key='unsold_households'`).Scan(&unsoldHouseholds)
	_ = a.db.QueryRow(`SELECT CAST(value AS REAL) FROM settings WHERE key='sold_area'`).Scan(&soldArea)
	_ = a.db.QueryRow(`SELECT CAST(value AS REAL) FROM settings WHERE key='unsold_area'`).Scan(&unsoldArea)
	var submitted, verified, reported, verifiedArea int
	_ = a.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(CASE WHEN status='verified' THEN 1 ELSE 0 END),0), COALESCE(SUM(CASE WHEN certificate_area>0 THEN 1 ELSE 0 END),0), COALESCE(SUM(CASE WHEN status='verified' AND certificate_area>0 THEN 1 ELSE 0 END),0) FROM households WHERE voided_at=''`).Scan(&submitted, &verified, &reported, &verifiedArea)
	type phaseRow struct {
		Phase     string `json:"phase"`
		Submitted int    `json:"submitted"`
		Verified  int    `json:"verified"`
	}
	type buildingRow struct {
		Building        int    `json:"building"`
		BuildingDisplay string `json:"buildingDisplay"`
		Submitted       int    `json:"submitted"`
		Verified        int    `json:"verified"`
	}
	type capacityRow struct {
		Capacity string `json:"capacity"`
		Count    int    `json:"count"`
	}
	phases := []phaseRow{}
	rows, _ := a.db.Query(`SELECT phase,COUNT(*),COALESCE(SUM(CASE WHEN status='verified' THEN 1 ELSE 0 END),0) FROM households WHERE voided_at='' GROUP BY phase ORDER BY phase`)
	if rows != nil {
		for rows.Next() {
			var row phaseRow
			if rows.Scan(&row.Phase, &row.Submitted, &row.Verified) == nil {
				phases = append(phases, row)
			}
		}
		rows.Close()
	}
	buildings := []buildingRow{}
	rows, _ = a.db.Query(`SELECT building,COUNT(*),COALESCE(SUM(CASE WHEN status='verified' THEN 1 ELSE 0 END),0) FROM households WHERE voided_at='' GROUP BY building ORDER BY building`)
	if rows != nil {
		for rows.Next() {
			var row buildingRow
			if rows.Scan(&row.Building, &row.Submitted, &row.Verified) == nil {
				if row.Building >= 1 && row.Building < len(buildingNames) {
					row.BuildingDisplay = buildingNames[row.Building] + "栋"
				}
				buildings = append(buildings, row)
			}
		}
		rows.Close()
	}
	counts := map[string]int{}
	rows, _ = a.db.Query(`SELECT participant_capacity,COUNT(*) FROM households WHERE status='verified' AND voided_at='' GROUP BY participant_capacity`)
	if rows != nil {
		for rows.Next() {
			var capacity string
			var count int
			if rows.Scan(&capacity, &count) == nil {
				counts[capacity] = count
			}
		}
		rows.Close()
	}
	participantTypes := []capacityRow{}
	for _, capacity := range []string{"业主本人", "共有权人推选代表", "单位业主授权代表", "业主书面委托代理人"} {
		participantTypes = append(participantTypes, capacityRow{Capacity: capacity, Count: counts[capacity]})
	}
	rate := 0.0
	mode := "sample"
	source := "SQLite 尚未设置应登记业主代表总数"
	if eligible > 0 {
		rate = math.Round(float64(verified)/float64(eligible)*1e6) / 1e6
		mode = "live"
		source = "和喜御南台 OpenWrt SQLite 实时汇总"
	}
	if submitted > 0 || verified > 0 {
		mode = "live"
		if eligible > 0 {
			source = "和喜御南台 OpenWrt SQLite 实时汇总"
		} else {
			source = "SQLite 实时登记（应登记业主代表总数待设置）"
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"schemaVersion": 2, "dataMode": mode, "updatedAt": time.Now().Format(time.RFC3339), "sourceLabel": source, "scopeLabel": "和喜御南台一二期",
		"registration": map[string]any{"submitted": submitted, "verified": verified, "eligibleTotal": eligible, "totalArea": totalArea, "coverageRate": rate},
		"quorumReference": map[string]any{
			"requiredPeople": int(math.Ceil(float64(eligible) * 2 / 3)),
			"requiredArea":   math.Round(totalArea*2/3*100) / 100,
			"peopleRule":     "参与人数不少于总业主代表人数的三分之二",
			"areaRule":       "参与面积不少于专有部分总面积的三分之二",
		},
		"inventory": map[string]any{
			"totalBuildings": totalBuildings, "totalHouseholds": totalHouseholds,
			"soldHouseholds": soldHouseholds, "unsoldHouseholds": unsoldHouseholds,
			"totalArea": totalArea, "soldArea": soldArea, "unsoldArea": unsoldArea,
			"householdsReconciled": totalHouseholds > 0 && soldHouseholds+unsoldHouseholds == totalHouseholds,
			"areaReconciled":       totalArea > 0 && math.Abs(totalArea-soldArea-unsoldArea) < 0.1,
			"note":                 "基础数据由建设单位提供、筹备组核对；物业公司配合核对交付和经营资料。公开仅展示汇总，不展示业主个人信息。",
		},
		"byPhase": phases, "byBuilding": buildings,
		"area":             map[string]any{"reportedCount": reported, "verifiedCount": verifiedArea, "note": "自报房产证面积只作登记核验，不公开逐户面积，也不直接作为法定表决面积。"},
		"participantTypes": participantTypes,
	})
}

func authorized(r *http.Request, token string) bool {
	if token == "" {
		return false
	}
	header := r.Header.Get("Authorization")
	supplied := strings.TrimPrefix(header, "Bearer ")
	return len(supplied) == len(token) && subtle.ConstantTimeCompare([]byte(supplied), []byte(token)) == 1
}

type operator struct {
	Name string
	Role string
}

func (a *app) authenticate(r *http.Request) (operator, bool) {
	if authorized(r, a.adminToken) {
		return operator{Name: "主管理员", Role: "admin"}, true
	}
	if authorized(r, a.reviewerToken) {
		return operator{Name: "复核员", Role: "reviewer"}, true
	}
	return operator{}, false
}

func (a *app) audit(actor, role, action, targetType, targetID, oldValue, newValue, reason string) {
	_, err := a.db.Exec(`INSERT INTO audit_logs(actor,actor_role,action,target_type,target_id,old_value,new_value,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		actor, role, action, targetType, targetID, oldValue, newValue, reason, time.Now().Format(time.RFC3339))
	if err != nil {
		log.Printf("audit write failed: %v", err)
	}
}

func (a *app) list() ([]household, error) {
	rows, err := a.db.Query(`SELECT id,receipt,household_key,phase,building,floor,room_suffix,room_number,certificate_area,participant_name,participant_capacity,status,created_at,updated_at FROM households WHERE voided_at='' ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []household{}
	for rows.Next() {
		var h household
		if err := rows.Scan(&h.ID, &h.Receipt, &h.HouseholdKey, &h.Phase, &h.Building, &h.Floor, &h.RoomSuffix, &h.RoomNumber, &h.CertificateArea, &h.ParticipantName, &h.ParticipantCapacity, &h.Status, &h.CreatedAt, &h.UpdatedAt); err != nil {
			return nil, err
		}
		if h.Building >= 1 && h.Building < len(buildingNames) {
			h.BuildingDisplay = buildingNames[h.Building] + "栋"
		}
		h.RoomDisplay = h.RoomNumber + "室"
		list = append(list, h)
	}
	return list, rows.Err()
}

func (a *app) admin(w http.ResponseWriter, r *http.Request, path string) {
	op, ok := a.authenticate(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "code": "UNAUTHORIZED", "message": "管理员凭证无效"})
		return
	}
	if path == "/api/admin/list" && r.Method == http.MethodGet {
		list, err := a.list()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "message": "读取台账失败"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "actor": op.Name, "role": op.Role, "records": list})
		return
	}
	if path == "/api/admin/audit" && r.Method == http.MethodGet {
		rows, err := a.db.Query(`SELECT id,actor,actor_role,action,target_type,target_id,old_value,new_value,reason,created_at FROM audit_logs ORDER BY id DESC LIMIT 200`)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "message": "读取审计日志失败"})
			return
		}
		defer rows.Close()
		logs := []map[string]any{}
		for rows.Next() {
			var id int64
			var actor, role, action, targetType, targetID, oldValue, newValue, reason, createdAt string
			if rows.Scan(&id, &actor, &role, &action, &targetType, &targetID, &oldValue, &newValue, &reason, &createdAt) == nil {
				logs = append(logs, map[string]any{"id": id, "actor": actor, "role": role, "action": action, "targetType": targetType, "targetId": targetID, "oldValue": oldValue, "newValue": newValue, "reason": reason, "createdAt": createdAt})
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "actor": op.Name, "role": op.Role, "logs": logs})
		return
	}
	var input struct {
		ID               int64   `json:"id"`
		Status           string  `json:"status"`
		Reason           string  `json:"reason"`
		Kind             string  `json:"kind"`
		EligibleTotal    int     `json:"eligibleTotal"`
		TotalArea        float64 `json:"totalArea"`
		TotalBuildings   int     `json:"totalBuildings"`
		TotalHouseholds  int     `json:"totalHouseholds"`
		SoldHouseholds   int     `json:"soldHouseholds"`
		UnsoldHouseholds int     `json:"unsoldHouseholds"`
		SoldArea         float64 `json:"soldArea"`
		UnsoldArea       float64 `json:"unsoldArea"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "message": err.Error()})
		return
	}
	now := time.Now().Format(time.RFC3339)
	switch path {
	case "/api/admin/status":
		if input.ID <= 0 || (input.Status != "pending" && input.Status != "verified") {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "message": "参数无效"})
			return
		}
		var oldStatus string
		if err := a.db.QueryRow(`SELECT status FROM households WHERE id=? AND voided_at=''`, input.ID).Scan(&oldStatus); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "message": "记录不存在"})
			return
		}
		_, _ = a.db.Exec(`UPDATE households SET status=?,updated_at=? WHERE id=?`, input.Status, now, input.ID)
		a.audit(op.Name, op.Role, "STATUS_"+strings.ToUpper(input.Status), "household", strconv.FormatInt(input.ID, 10), oldStatus, input.Status, strings.TrimSpace(input.Reason))
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "actor": op.Name})
	case "/api/admin/delete":
		reason := strings.TrimSpace(input.Reason)
		if reason == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "message": "作废登记必须填写原因"})
			return
		}
		var oldStatus, householdKey string
		if err := a.db.QueryRow(`SELECT status,household_key FROM households WHERE id=? AND voided_at=''`, input.ID).Scan(&oldStatus, &householdKey); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "message": "记录不存在"})
			return
		}
		_, err := a.db.Exec(`UPDATE households SET original_household_key=?,household_key=?,voided_at=?,void_reason=?,voided_by=?,updated_at=? WHERE id=?`,
			householdKey, fmt.Sprintf("void:%d:%s", input.ID, householdKey), now, reason, op.Name, now, input.ID)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "message": "作废记录失败"})
			return
		}
		a.audit(op.Name, op.Role, "VOID", "household", strconv.FormatInt(input.ID, 10), oldStatus, "voided", reason)
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "actor": op.Name})
	case "/api/admin/export-log":
		if op.Role != "admin" {
			writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "message": "复核员不能导出真实明细"})
			return
		}
		a.audit(op.Name, op.Role, "EXPORT_CSV", "household", "all", "", input.Kind, "管理员从页面导出真实明细CSV")
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	case "/api/admin/settings":
		if op.Role != "admin" {
			writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "message": "复核员不能修改正式基数"})
			return
		}
		if input.EligibleTotal <= 0 || input.TotalArea <= 0 || input.TotalArea > 10000000 ||
			input.TotalBuildings <= 0 || input.TotalHouseholds <= 0 || input.SoldHouseholds < 0 || input.UnsoldHouseholds < 0 ||
			input.SoldArea < 0 || input.UnsoldArea < 0 {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "message": "正式基数存在无效数字"})
			return
		}
		if input.SoldHouseholds+input.UnsoldHouseholds != input.TotalHouseholds {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "message": "已售户数加未售户数必须等于总户数"})
			return
		}
		if math.Abs(input.TotalArea-input.SoldArea-input.UnsoldArea) >= 0.1 {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "message": "已售面积加未售面积必须等于总专有面积"})
			return
		}
		settings := map[string]string{
			"eligible_total": strconv.Itoa(input.EligibleTotal), "total_area": strconv.FormatFloat(input.TotalArea, 'f', 2, 64),
			"total_buildings": strconv.Itoa(input.TotalBuildings), "total_households": strconv.Itoa(input.TotalHouseholds),
			"sold_households": strconv.Itoa(input.SoldHouseholds), "unsold_households": strconv.Itoa(input.UnsoldHouseholds),
			"sold_area": strconv.FormatFloat(input.SoldArea, 'f', 2, 64), "unsold_area": strconv.FormatFloat(input.UnsoldArea, 'f', 2, 64),
		}
		for key, value := range settings {
			_, _ = a.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`, key, value, now)
		}
		newValue, _ := json.Marshal(settings)
		a.audit(op.Name, op.Role, "SET_BASELINE", "settings", "public_baseline", "", string(newValue), strings.TrimSpace(input.Reason))
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "actor": op.Name, "eligibleTotal": input.EligibleTotal, "totalArea": input.TotalArea})
	case "/api/admin/settings/reset":
		if op.Role != "admin" {
			writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "message": "复核员不能重置正式基数"})
			return
		}
		for _, key := range []string{"eligible_total", "total_area", "total_buildings", "total_households", "sold_households", "unsold_households", "sold_area", "unsold_area"} {
			_, _ = a.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES(?,'0',?) ON CONFLICT(key) DO UPDATE SET value='0',updated_at=excluded.updated_at`, key, now)
		}
		a.audit(op.Name, op.Role, "RESET_BASELINE", "settings", "public_baseline", "configured", "0", "管理员重置公开看板基数")
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "actor": op.Name, "eligibleTotal": 0, "totalArea": 0})
	default:
		writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "message": "管理员接口不存在"})
	}
}

func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if a.cors(w, r) {
		return
	}
	path := strings.TrimSuffix(r.URL.Path, "/")
	switch {
	case path == "/api/ping":
		if err := a.db.Ping(); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "database": false})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "hexi-sqlite-api", "database": true, "serverTime": time.Now().Format(time.RFC3339)})
	case path == "/api/register":
		a.register(w, r)
	case path == "/api/progress":
		a.progress(w)
	case strings.HasPrefix(path, "/api/admin/"):
		a.admin(w, r, path)
	default:
		writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "message": "接口不存在"})
	}
}

func runBackup(db *sql.DB, backupDir string) {
	if err := os.MkdirAll(backupDir, 0700); err != nil {
		log.Printf("backup mkdir failed: %v", err)
		return
	}
	now := time.Now()
	target := filepath.Join(backupDir, "registrations-"+now.Format("20060102")+".sqlite3")
	_ = os.Remove(target)
	if _, err := db.Exec("VACUUM INTO ?", target); err != nil {
		log.Printf("sqlite backup failed: %v", err)
		return
	}
	_ = os.Chmod(target, 0600)
	entries, _ := os.ReadDir(backupDir)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasPrefix(entry.Name(), "registrations-") {
			continue
		}
		info, err := entry.Info()
		if err == nil && now.Sub(info.ModTime()) > 8*24*time.Hour {
			_ = os.Remove(filepath.Join(backupDir, entry.Name()))
		}
	}
}

func backupLoop(db *sql.DB, backupDir string) {
	runBackup(db, backupDir)
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for range ticker.C {
		runBackup(db, backupDir)
	}
}

func main() {
	dbPath := envOr("DB_PATH", "/srv/hexi/data/registrations.sqlite3")
	backupDir := envOr("BACKUP_DIR", "/srv/hexi/backups")
	listen := envOr("LISTEN_ADDR", "127.0.0.1:8787")
	db, err := openDB(dbPath)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	go backupLoop(db, backupDir)
	application := &app{db: db, adminToken: readToken(), reviewerToken: readReviewerToken()}
	server := &http.Server{Addr: listen, Handler: application, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("hexi SQLite API listening on %s", listen)
	log.Fatal(server.ListenAndServe())
}
