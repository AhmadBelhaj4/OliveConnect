package tn.oliveconnect.tour.repository;

import java.time.LocalDate;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Repository;
import tn.oliveconnect.common.enums.Role;
import tn.oliveconnect.common.enums.TourStatus;
import tn.oliveconnect.security.AuthUser;
import tn.oliveconnect.tour.document.TourDocument;

/** Filtres dynamiques de la liste des tournées (DAO : uniquement de la requête). */
@Repository
public class TourSearchRepository {
    private final MongoTemplate mongo;

    public TourSearchRepository(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    public Page<TourDocument> search(AuthUser me, TourStatus status, LocalDate date, String teamLeaderId, Pageable pageable) {
        Query q = new Query();
        if (me.hasRole(Role.TEAM_LEADER)) {
            q.addCriteria(Criteria.where("teamLeaderId").is(me.id()));
        } else if (teamLeaderId != null && !teamLeaderId.isBlank()) {
            q.addCriteria(Criteria.where("teamLeaderId").is(teamLeaderId));
        }
        if (status != null) {
            q.addCriteria(Criteria.where("status").is(status));
        }
        if (date != null) {
            q.addCriteria(Criteria.where("tourDate").is(date));
        }
        long total = mongo.count(q, TourDocument.class);
        List<TourDocument> content = mongo.find(Query.of(q).with(pageable), TourDocument.class);
        return new PageImpl<>(content, pageable, total);
    }
}
