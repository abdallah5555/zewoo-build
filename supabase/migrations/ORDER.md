# ترتيب الميجريشنز من الصفر

الترتيب ده هو اللي بيتبني بيه القاعدة من الأول. الأرقام المكرّرة معناها إن
ملفين اتكتبوا في نفس الوقت من مسارين مختلفين، والترتيب بينهم هو اللي مكتوب
هنا (بالاسم أبجديًا). الاتنين `create or replace` فالأغلب بيمشي، بس دي أكتر
حاجة ممكن تكسر بناء من الصفر — لو ظهر تعارض، ده مكانه.

| # | الملف | رقم مكرّر؟ |
|---|-------|-----------|
| 1 | `0001_init.sql` |  |
| 2 | `0002_accounts.sql` |  |
| 3 | `0003_ordering.sql` |  |
| 4 | `0004_courier.sql` |  |
| 5 | `0005_delivery_code.sql` |  |
| 6 | `0006_courier_feed_broadcast.sql` |  |
| 7 | `0007_dispatch_ops.sql` |  |
| 8 | `0008_phone_login.sql` |  |
| 9 | `0009_review_gate.sql` |  |
| 10 | `0010_vehicle_model.sql` |  |
| 11 | `0011_password_resets_grouped.sql` |  |
| 12 | `0012_signup_steps.sql` |  |
| 13 | `0013_whatsapp_number.sql` |  |
| 14 | `0014_number_provenance.sql` |  |
| 15 | `0015_contact_and_realtime.sql` |  |
| 16 | `0016_push_notifications.sql` |  |
| 17 | `0017_shop_customer_contact.sql` |  |
| 18 | `0018_transfer_proof.sql` |  |
| 19 | `0019_saved_addresses.sql` |  |
| 20 | `0020_courier_basket_missing.sql` |  |
| 21 | `0021_delivery_fee_cash.sql` |  |
| 22 | `0022_delivery_earning_on_fee.sql` |  |
| 23 | `0023_delivery_fee_state.sql` |  |
| 24 | `0024_transfer_proof_image.sql` |  |
| 25 | `0025_proof_storage_helpers.sql` |  |
| 26 | `0026_proof_read_own_upload.sql` |  |
| 27 | `0027_null_safe_order_access.sql` |  |
| 28 | `0028_proof_thread_open_until_close.sql` |  |
| 29 | `0029_confirm_only_on_live_order.sql` |  |
| 30 | `0030_order_bill.sql` |  |
| 31 | `0031_item_review.sql` |  |
| 32 | `0032_account_deletion.sql` |  |
| 33 | `0033_product_prep_minutes.sql` |  |
| 34 | `0034_ratings_two_way.sql` |  |
| 35 | `0036_dispatch_at_placement.sql` |  |
| 36 | `0037_ops_board_on_the_road.sql` |  |
| 37 | `0038_chat_with_courier_and_contact_expiry.sql` |  |
| 38 | `0039_proof_photo_delete.sql` |  |
| 39 | `0040_profile_phone_at_signup.sql` |  |
| 40 | `0041_payment_choice_flag.sql` |  |
| 41 | `0042_buy_for_me.sql` | نعم |
| 42 | `0042_help_library.sql` | نعم |
| 43 | `0043_help_articles_seed.sql` | نعم |
| 44 | `0043_place_buy_for_me.sql` | نعم |
| 45 | `0044_help_articles_expand.sql` | نعم |
| 46 | `0044_pickup_buy_for_me.sql` | نعم |
| 47 | `0045_courier_sees_adhoc_shop.sql` | نعم |
| 48 | `0045_help_keyword_boosts.sql` | نعم |
| 49 | `0046_confirm_transfer_buy_for_me.sql` | نعم |
| 50 | `0046_help_articles_money_flow.sql` | نعم |
| 51 | `0047_cash_ledger_buy_for_me.sql` | نعم |
| 52 | `0047_help_articles_greetings_edges.sql` | نعم |
| 53 | `0048_cash_ledger_party_check.sql` | نعم |
| 54 | `0048_help_articles_price_fix.sql` | نعم |
| 55 | `0049_help_clips.sql` | نعم |
| 56 | `0049_parcel.sql` | نعم |
| 57 | `0050_courier_sees_parcel.sql` |  |
| 58 | `0051_courier_parcel_photo.sql` |  |
| 59 | `0052_cash_ledger_parcel_pickup.sql` |  |
| 60 | `0053_ops_admin_read.sql` |  |
| 61 | `0054_courier_suspension.sql` |  |
| 62 | `0055_courier_wallet_suspended.sql` |  |
| 63 | `0056_ops_couriers_suspended.sql` |  |
| 64 | `0057_support_contact.sql` |  |
| 65 | `0058_join_courier.sql` |  |
| 66 | `0059_can_order_gates.sql` |  |
| 67 | `0060_app_waitlist.sql` |  |
| 68 | `0061_waitlist_phone_check.sql` |  |
| 69 | `0062_ad_slots.sql` |  |
| 70 | `0063_whatsapp_ordering.sql` |  |
| 71 | `0064_zone_area_hours.sql` |  |
| 72 | `0065_cash_wording_and_reimbursement.sql` |  |
| 73 | `0066_ops_orders_source.sql` |  |
| 74 | `0067_wa_debug.sql` |  |
| 75 | `0068_wa_debug_status.sql` |  |
| 76 | `0069_whatsapp_inbox.sql` |  |
| 77 | `0070_ops_cancel_after_pickup.sql` |  |
| 78 | `0072_wa_handoffs.sql` |  |
| 79 | `0074_cancel_after_pickup_error.sql` |  |
| 80 | `0075_claim_after_reject.sql` |  |
| 81 | `0076_claim_marks_assigned.sql` |  |
| 82 | `0077_reply_bank.sql` |  |
| 83 | `0078_reply_bank_layers.sql` |  |
| 84 | `0079_wa_handoff_set.sql` |  |
| 85 | `0080_help_search_real_hits.sql` | نعم |
| 86 | `0080_wa_address_confirm.sql` | نعم |
| 87 | `0081_place_order_idempotency.sql` | نعم |
| 88 | `0081_wa_handoff_push.sql` | نعم |
| 89 | `0082_no_self_rating.sql` | نعم |
| 90 | `0082_ops_telegram.sql` | نعم |
| 91 | `0083_no_self_claim.sql` | نعم |
| 92 | `0083_ops_telegram_one_number.sql` | نعم |
| 93 | `0084_ops_tg_per_message.sql` | نعم |
| 94 | `0084_order_advance_one_step.sql` | نعم |
| 95 | `0085_handoff_tg_open_only.sql` | نعم |
| 96 | `0085_pickup_ignores_rejected_stops.sql` | نعم |
| 97 | `0086_ops_tg_labels.sql` | نعم |
| 98 | `0086_proof_chat_realtime.sql` | نعم |
| 99 | `0087_order_shop_cancelled_guard.sql` | نعم |
| 100 | `0087_push_title_label.sql` | نعم |
| 101 | `0088_cairo_day_boundary.sql` | نعم |
| 102 | `0088_tg_link_to_ops_screen.sql` | نعم |
| 103 | `0089_review_queue_pending_docs.sql` |  |
| 104 | `0090_collect_cash_per_stop.sql` |  |
| 105 | `0091_refund_on_cancel.sql` |  |
| 106 | `0092_day_counters.sql` |  |
| 107 | `0093_no_close_without_fee.sql` |  |
| 108 | `0094_reset_request_cap.sql` |  |
| 109 | `0095_reset_registered_only.sql` |  |
| 110 | `0096_recovery_code.sql` |  |
| 111 | `0097_wa_reason_groups.sql` |  |
| 112 | `0098_tg_title_from_reason.sql` | نعم |
| 113 | `0098_wa_reason_labels.sql` | نعم |
| 114 | `0099_tg_deep_link.sql` |  |
| 115 | `0100_tg_single_link.sql` |  |
| 116 | `0101_tg_link_web_thread.sql` |  |
| 117 | `0102_check_recovery_code.sql` | نعم |
| 118 | `0102_order_alerts.sql` | نعم |
| 119 | `0103_bill_adhoc_shop.sql` | نعم |
| 120 | `0103_fleets.sql` | نعم |
| 121 | `0104_rates_discounts.sql` |  |
| 122 | `0105_discount_redemptions.sql` |  |
| 123 | `0106_product_showcase.sql` |  |
| 124 | `0107_shop_subscriptions.sql` |  |
| 125 | `0108_expire_unaccepted_orders.sql` |  |
| 126 | `0109_daily_summary.sql` |  |
| 127 | `0110_light_inventory.sql` |  |
| 128 | `0111_shop_staff_roles.sql` |  |
| 129 | `0112_shop_staff_permissions.sql` |  |
| 130 | `0113_courier_location.sql` |  |
| 131 | `0114_claim_needs_ready.sql` |  |
| 132 | `0115_courier_push_when_claimable.sql` |  |
| 133 | `0116_one_claim_push.sql` |  |
| 134 | `0117_claim_from_placement.sql` |  |
| 135 | `0118_release_courier_on_shop_drop.sql` |  |
| 136 | `0119_claim_when_shop_accepts.sql` |  |
| 137 | `0120_ready_push_wording.sql` |  |
| 138 | `0121_no_self_order.sql` |  |
| 139 | `0122_no_acting_on_own_order.sql` |  |
| 140 | `0123_availability_nudges.sql` |  |
| 141 | `0124_app_errors.sql` |  |
| 142 | `0125_daily_nudges.sql` |  |
| 143 | `0126_shop_role_default_fix.sql` |  |
| 144 | `0127_role_switch.sql` |  |
| 145 | `0128_close_stops_on_cancel.sql` |  |
| 146 | `0129_help_categories.sql` |  |
| 147 | `0130_shop_visibility.sql` |  |
| 148 | `0131_no_death_on_a_timer.sql` |  |
| 149 | `0132_dispatch_clock_halved.sql` |  |
| 150 | `0133_cancel_reason_on_order.sql` |  |
| 151 | `0134_batch_board_calls.sql` |  |
| 152 | `0135_require_client_token.sql` |  |
| 153 | `0136_order_rate_guard.sql` |  |
| 154 | `0137_orders_read_needs_permission.sql` |  |
| 155 | `0138_nudges_only_when_sent.sql` |  |
| 156 | `0139_shop_day_split.sql` |  |
| 157 | `0140_courier_release.sql` |  |
| 158 | `0141_courier_recent_closed.sql` |  |
| 159 | `0142_last_courier_id.sql` |  |
| 160 | `0143_cancel_event_name.sql` |  |
| 161 | `0144_recent_closed_earning.sql` |  |
| 162 | `0145_ops_board_dropoff_zone.sql` |  |
| 163 | `0146_ops_board_map_link.sql` |  |
| 164 | `0147_claim_early_holding_cap.sql` |  |
| 165 | `0148_courier_day_cancelled.sql` |  |
| 166 | `0149_courier_day_ledger_fee.sql` |  |
| 167 | `0150_fee_vs_recorded_earning.sql` |  |
| 168 | `0151_lock_error_shape.sql` |  |
| 169 | `0152_lock_attempts_in_digest.sql` |  |
| 170 | `0153_platform_borne_shop_cash.sql` |  |
| 171 | `0154_platform_borne_settles_on_payout.sql` |  |
| 172 | `0155_write_off_marks_not_settles.sql` |  |
| 173 | `0156_board_owed_to_couriers.sql` |  |
| 174 | `0157_owed_line_in_summary.sql` |  |
| 175 | `0158_settle_only_finished_orders.sql` |  |
| 176 | `0159_one_cash_expression.sql` |  |
| 177 | `0160_board_and_reimburse_same_source.sql` |  |
| 178 | `0161_earnings_one_source.sql` |  |
| 179 | `0162_earnings_today_definition.sql` |  |
| 180 | `0163_push_one_milestone.sql` |  |
| 181 | `0164_courier_needs_help.sql` |  |
| 182 | `0165_clear_needs_help_reason.sql` |  |
| 183 | `0166_courier_wallet.sql` |  |
| 184 | `0168_fleet_add_driver_reactivate.sql` |  |
| 185 | `0169_courier_save_my_details.sql` |  |
| 186 | `0170_documents_declined_state.sql` |  |
| 187 | `0171_documents_gate_and_plate.sql` |  |
| 188 | `0172_plate_cleared_on_bicycle.sql` |  |
| 189 | `0173_home_kitchen_days.sql` |  |
| 190 | `0174_shop_private_address.sql` |  |
| 191 | `0175_shop_address_switchover.sql` |  |
| 192 | `0176_home_kitchen_address_enforced.sql` |  |
| 193 | `0177_confirm_number_by_sender.sql` |  |
| 194 | `0178_help_articles_columns.sql` |  |
| 195 | `0179_wallet_payment_before_cooking.sql` |  |
| 196 | `0180_shops_private_columns_revoked.sql` |  |
| 197 | `0181_restore_shops_columns_temporarily.sql` |  |
| 198 | `0182_cook_role.sql` |  |
| 199 | `0183_kitchen_public_address_on_edit.sql` |  |
| 200 | `0184_review_state_ops_only.sql` |  |
| 201 | `0185_orders_number_gate.sql` |  |
| 202 | `0186_confirm_number_audit.sql` |  |
| 203 | `0187_revoke_wallet_number_select.sql` |  |
| 204 | `0188_phone_shape_constraint.sql` |  |
| 205 | `0189_shop_phone.sql` |  |
| 206 | `0190_shop_categories.sql` |  |
| 207 | `0191_shop_category_constraint.sql` |  |
| 208 | `0192_shop_category_all_ten.sql` |  |
| 209 | `0193_courier_application_row.sql` |  |
| 210 | `0194_courier_application_document_ids.sql` |  |
| 211 | `0195_review_state_no_row_is_pending.sql` |  |
| 212 | `0196_close_stale_orders.sql` |  |
| 213 | `0197_hold_two_orders_for_an_hour.sql` |  |
| 214 | `0198_system_cancel_writes_reason.sql` |  |
| 215 | `0199_shops_is_test_flag.sql` |  |
| 216 | `0200_shops_is_test_select_grant.sql` |  |
| 217 | `0201_courier_pickup_addresses.sql` |  |
| 218 | `0202_courier_feed_hides_pickup_address.sql` |  |
| 219 | `0203_courier_feed_hides_wallet_number.sql` |  |
| 220 | `0204_courier_feed_hides_customer_address.sql` |  |
| 221 | `0205_cancel_reason_from_event.sql` |  |
| 222 | `0206_error_pulse.sql` |  |
| 223 | `0207_nearest_courier_refund_and_state_timeouts.sql` |  |
| 224 | `0208_ops_tg_order_alerts_rls.sql` |  |
| 225 | `0209_crash_reports.sql` |  |
| 226 | `0210_help_quick_answers_from_table.sql` |  |
| 227 | `0211_courier_identity_fields.sql` |  |
| 228 | `0212_crash_pulse.sql` |  |
| 229 | `0213_help_answers_for_new_screens.sql` |  |
| 230 | `0214_rls_on_internal_tables.sql` |  |
| 231 | `0215_details_done_from_data.sql` |  |
| 232 | `0216_no_auto_cancel_reminders.sql` |  |
| 233 | `0217_shop_hours_and_no_close_block.sql` |  |
| 234 | `0218_shop_hours_override.sql` |  |
| 235 | `0219_order_address_change.sql` |  |
| 236 | `0220_platform_refund_charges_shop.sql` |  |
| 237 | `0221_ops_couriers_role_filter.sql` |  |
| 238 | `0222_shop_refusal_after_collection.sql` |  |
| 239 | `0223_shop_subscription_stops_new_orders.sql` |  |
| 240 | `0224_rating_threshold.sql` |  |
| 241 | `0225_courier_rating_unlock.sql` |  |
| 242 | `0226_courier_capacity_floor.sql` |  |
| 243 | `0227_courier_capacity_numbers.sql` |  |
| 244 | `0228_capacity_no_dead_tiers.sql` |  |
| 245 | `0229_open_needs_confirmed_number_and_doc_request.sql` |  |
| 246 | `0230_document_review_is_not_approval.sql` |  |
| 247 | `0231_no_road_factor.sql` |  |
| 248 | `0232_push_direct_to_fcm.sql` |  |
| 249 | `0233_alert_says_which_surface.sql` |  |
| 250 | `0234_error_pulse_says_what_broke.sql` |  |
| 251 | `0235_refusal_is_not_a_problem.sql` |  |
| 252 | `0236_retire_expo_tokens.sql` |  |
| 253 | `0237_half_km_rounding.sql` |  |
| 254 | `0238_help_shop_hours_honest.sql` |  |
| 255 | `0239_fix_place_order_numeric.sql` |  |
| 256 | `0240_ops_alert_courier_holding.sql` |  |
| 257 | `0241_push_helpers_use_fcm.sql` |  |
| 258 | `0242_unverified_can_order.sql` |  |
| 259 | `0243_fleet_list_shows_everyone.sql` |  |
| 260 | `0244_customer_number_is_not_a_gate.sql` |  |
| 261 | `0245_shop_card_is_optional.sql` |  |
| 262 | `0246_dont_have_does_not_block.sql` |  |
| 263 | `0247_shop_verified_flag.sql` |  |
| 264 | `0248_help_shop_hours_truth.sql` |  |
| 265 | `0249_shop_open_now_public.sql` |  |
| 266 | `0250_shops_open_now_batch.sql` |  |
| 267 | `0251_refusals_are_not_errors.sql` |  |
| 268 | `0252_error_pulse_shows_version.sql` |  |
| 269 | `0253_fleet_statement_since_join.sql` |  |
| 270 | `0254_shop_approval_needs_one_product.sql` |  |
| 271 | `0255_required_documents_empty_vehicle.sql` |  |
| 272 | `0256_recompute_review_returns_status.sql` |  |
| 273 | `0257_request_document_honest_when_nothing_missing.sql` |  |
| 274 | `0258_verified_badge_truth.sql` |  |
| 275 | `0259_shop_category_free_text.sql` |  |
| 276 | `0260_help_licence_text_truth.sql` |  |
| 277 | `0261_boot_is_a_type.sql` |  |
| 278 | `0262_help_drafts_are_not_public.sql` |  |
| 279 | `0263_map_places.sql` |  |
| 280 | `0264_map_config.sql` |  |
| 281 | `0265_open_state_escalation.sql` |  |
| 282 | `0266_ops_alerts_twice_only.sql` |  |
| 283 | `0267_cancelled_at_always.sql` |  |
| 284 | `0268_profiles_is_test.sql` |  |
| 285 | `0269_ops_recipients.sql` |  |
| 286 | `0270_nudge_filters.sql` |  |
| 287 | `0271_load_test_runs.sql` |  |
| 288 | `0272_load_test_recycle.sql` |  |
| 289 | `0273_shop_no_response.sql` |  |
| 290 | `0274_ota_publishes.sql` |  |
| 291 | `0275_alert_ready_without_courier.sql` |  |
| 292 | `0276_no_test_order_alerts.sql` |  |
| 293 | `0277_delivering_clock.sql` |  |
| 294 | `0278_no_silent_cancel.sql` |  |
| 295 | `0279_test_scope_barrier.sql` |  |
| 296 | `0280_shop_open_state.sql` |  |
| 297 | `0281_shop_state_null_fix.sql` |  |
| 298 | `0282_test_scope_scan.sql` |  |
| 299 | `0283_order_is_test.sql` |  |
| 300 | `0284_number_not_a_dead_end.sql` |  |
| 301 | `0285_number_is_a_badge.sql` |  |
| 302 | `0286_declined_blocks_work.sql` |  |
| 303 | `0287_mine_never_disappears.sql` |  |
| 304 | `0288_courier_route.sql` |  |
| 305 | `0289_opposite_direction.sql` |  |
| 306 | `0290_courier_active_orders.sql` |  |
| 307 | `0291_nearest_first_claim.sql` |  |
| 308 | `0292_my_wallet.sql` |  |
| 309 | `0293_health_certificate.sql` |  |
| 310 | `0294_health_certificate_reasons.sql` |  |
| 311 | `0295_health_certificate_rejection.sql` |  |
| 312 | `0296_settle_on_delivery.sql` |  |
| 313 | `0297_earning_open_until_delivery.sql` |  |
| 314 | `0298_ops_settle_row.sql` |  |
| 315 | `0299_courier_km_from_courier.sql` |  |
| 316 | `0300_cancel_keeps_cash_open.sql` |  |
| 317 | `0301_courier_cant_reach.sql` |  |
| 318 | `0302_courier_cant_reach_guard.sql` |  |
| 319 | `0303_delivering_clock_fix.sql` |  |
| 320 | `0304_delivering_clock_anchor.sql` |  |
| 321 | `0305_claim_refusal_logging.sql` |  |
| 322 | `0306_capture_drift.sql` |  |

إجمالي الملفات: **322** · أرقام مكرّرة: **20**
