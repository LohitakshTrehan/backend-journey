package datamodels

import (
	"context"
	"errors"

	"go.mongodb.org/mongo-driver/v2/mongo"
)

// MongoStore keeps each note as one document, with its tags and comments inside it, and copies each
// author's name into the notes and comments that show it.
type MongoStore struct {
	db *mongo.Database
}

func NewMongoStore(db *mongo.Database) *MongoStore { return &MongoStore{db: db} }

var errMongoNotWritten = errors.New("not written yet")

type authorDoc struct {
	ID   string `bson:"_id"`
	Name string `bson:"name"`
}

// TODO: design the note document, as Go structs with bson tags like authorDoc's. One note document
// holds everything NotePage returns: the note's fields, a copy of its author's name, its tags, and an
// array of its comments, each with a copy of its author's name. Use the note's ID as its _id.

// Setup creates the collection's indexes; MongoDB creates collections on the first insert.
//
// TODO: create the index NotesByTag needs, with s.db.Collection("notes").Indexes().CreateOne or
// CreateMany. RenameAuthor finds notes by their author, and comments by theirs, so index those fields
// too.
func (s *MongoStore) Setup(ctx context.Context) error {
	return nil
}

func (s *MongoStore) CreateAuthor(ctx context.Context, a Author) error {
	_, err := s.db.Collection("authors").InsertOne(ctx, authorDoc{ID: a.ID, Name: a.Name})
	return err
}

// TODO: read the author's name with FindOne and a filter such as bson.D{{Key: "_id", Value: id}}; its
// mongo.ErrNoDocuments means ErrNotFound. Then insert one document. Store an empty array of comments,
// not nil: $push can't add to a field that is null.
func (s *MongoStore) CreateNote(ctx context.Context, n Note) error {
	return errMongoNotWritten
}

// TODO: read the comment author's name, then $push the comment into its note's array, in one
// UpdateOne. Keep the array in order with $push's $each and $sort modifiers, or sort it in NotePage.
// MatchedCount tells you whether the note existed.
func (s *MongoStore) AddComment(ctx context.Context, c Comment) error {
	return errMongoNotWritten
}

// TODO: one FindOne. The test counts calls: the page must come from one document.
func (s *MongoStore) NotePage(ctx context.Context, noteID string) (NotePage, error) {
	return NotePage{}, errMongoNotWritten
}

// TODO: one Find, filtered on the tag, with options.Find() to sort, limit and project. Leave the
// comments out of the projection: a list doesn't need them, and they're most of each document.
func (s *MongoStore) NotesByTag(ctx context.Context, tag string, limit int) ([]NoteSummary, error) {
	return nil, errMongoNotWritten
}

// TODO: update the author's document, then every copy of the name: on their notes (UpdateMany), and
// on their comments, which sit in other authors' notes too. To change only the matching elements of
// an array, set "comments.$[c].authorName" with an array filter on "c.authorId":
// options.UpdateMany().SetArrayFilters(...).
func (s *MongoStore) RenameAuthor(ctx context.Context, authorID, name string) error {
	return errMongoNotWritten
}

// TODO: an aggregation pipeline: $unwind the tags, then $group them with a $sum.
func (s *MongoStore) TagCounts(ctx context.Context) (map[string]int, error) {
	return nil, errMongoNotWritten
}
